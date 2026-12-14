// Batch-fetch linux.do JSON through the logged-in Chrome. Saves under data/raw/, judges
// nothing. Pure logic: no process.exit, no own argv — the CLI wraps it, crawl.ts imports it.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FatalError } from "../lib/fatal";
import { safe, searchFile } from "../lib/naming";
import { NOTES, RAW, TODO_FILE } from "../lib/paths";
import { searchDisabled } from "../lib/throttle";
import type { NoteRow, TopicDoc, TopicPost } from "../lib/types";
import type { PageResult } from "./page-fetch";
import { pageFetch } from "./page-fetch";

const shortHash = (s: string): string => crypto.createHash("sha1").update(s).digest("hex").slice(0, 8);

interface Target {
	kind: string;
	file: string;
	merge?: boolean;
}

// URL -> stable readable file. Same URL always lands in the same file.
function targetFor(url: string): Target {
	const [p, q] = url.split("?");
	const qs = new URLSearchParams(q || "");
	let m: RegExpMatchArray | null;
	if ((m = p.match(/^\/t\/(\d+)(?=[./]|$)/))) {
		// /t/<id>.json and /t/<id>/posts.json both carry posts: merge into one file, nothing gets lost.
		if (/posts\.json$/.test(p)) return { kind: "topic", file: `topic/${m[1]}.json`, merge: true };
		if (/post_ids\.json$/.test(p)) return { kind: "ids", file: `ids/${m[1]}-at-${qs.get("post_number") || 1}.json` };
		return { kind: "topic", file: `topic/${m[1]}.json`, merge: true };
	}
	if ((m = p.match(/^\/search\.json$/))) {
		return {
			kind: "search",
			file: searchFile(qs.get("q"), qs.get("page")),
		};
	}
	if ((m = p.match(/^\/c\/(\d+)\/l\/latest\.json$/)))
		return { kind: "list", file: `list/c${m[1]}${qs.get("page") ? `-p${qs.get("page")}` : ""}.json` };
	if ((m = p.match(/^\/tag\/(.+?)\.json$/)))
		return { kind: "list", file: `tag/${safe(decodeURIComponent(m[1]))}.json` };
	if ((m = p.match(/^\/(latest|top|new|hot|categories|unread)(\.json)?$/)))
		return {
			kind: "list",
			file: `site/${m[1]}${qs.get("period") ? `-${safe(qs.get("period"))}` : ""}${qs.get("page") ? `-p${qs.get("page")}` : ""}.json`,
		};
	return { kind: "other", file: `other/${safe(p.slice(1).replace(/\//g, "-")) || "root"}-${shortHash(url)}.json` };
}

// Fields that describe the topic itself. /t/<id>/posts.json carries posts but no topic metadata,
// so it must not be allowed to blank out what an earlier /t/<id>.json told us.
const TOPIC_FIELDS = [
	"title",
	"posts_count",
	"highest_post_number",
	"last_posted_at",
	"created_at",
	"category_id",
	"tags",
	"closed",
	"archived",
	"views",
];

function mergeTopic(oldDoc: TopicDoc | null, newDoc: TopicDoc): TopicDoc {
	const posts = new Map<string, TopicPost>();
	for (const p of oldDoc?.post_stream?.posts || []) posts.set(String(p.id), p);
	for (const p of newDoc?.post_stream?.posts || []) posts.set(String(p.id), p);
	const merged = [...posts.values()].sort((a, b) => a.post_number - b.post_number);
	const known = [...new Set(merged.map((p) => String(p.id)))];

	const base: TopicDoc = Object.assign({}, oldDoc || {}, newDoc || {});
	for (const f of TOPIC_FIELDS) if (base[f] == null && oldDoc && oldDoc[f] != null) base[f] = oldDoc[f];

	// posts.json answers carry no post_stream.stream; keep the old id list rather than null it out.
	const oldPs = oldDoc?.post_stream || {};
	const newPs = newDoc?.post_stream || {};
	// the cached counters must not contradict the posts we now hold, or the digest header lies
	const mergedMax = merged.length ? merged[merged.length - 1].post_number : 0;
	base.highest_post_number = Math.max(base.highest_post_number || 0, mergedMax);
	base.posts_count = Math.max(base.posts_count || 0, merged.length);

	return Object.assign(base, {
		post_stream: Object.assign({}, oldPs, newPs, { posts: merged, stream: newPs.stream || oldPs.stream || [] }),
		_known_post_ids: known,
		_merged_at: new Date().toISOString(),
	});
}

export interface FetchOptions {
	session: string;
	batch: number;
	conc: number;
	rateN: number;
	rateWindow: number;
	// bootstrap/daily run for hours at 2 req/10s; entries need a live heartbeat,
	// not a full log dumped only when the whole round ends.
	onProgress?: (line: string) => void;
}

export interface FetchReport {
	ok: number;
	failed: number;
	total: number;
	seconds: string;
	todo: string[];
	log: string[];
	noteRows: NoteRow[];
}

// The page script must run inside the browser page, so we serialize the real typed
// function with .toString() and bind the batch/limits through its one PageCfg argument.
const pageCode = (batch: string[], o: FetchOptions): string =>
	`(${pageFetch.toString()})(${JSON.stringify({ urls: batch, conc: o.conc, rateN: o.rateN, rateWindow: o.rateWindow })})`;

function runBatch(batch: string[], o: FetchOptions): { results: PageResult[]; blocked: boolean } {
	const tmp = path.join(os.tmpdir(), `pwfetch-${process.pid}-${Date.now()}.json`);
	try {
		execFileSync("playwright-cli", [`-s=${o.session}`, "eval", `--filename=${tmp}`, pageCode(batch, o)], {
			stdio: ["ignore", "pipe", "pipe"],
			maxBuffer: 8 * 1024 * 1024,
		});
	} catch (e) {
		const err = e as { stderr?: string | Buffer; stdout?: string | Buffer; message?: string };
		const msg = String(err.stderr || "") + String(err.stdout || "") + String(err.message || "");
		if (/not found|No session|not connected|attach|not open/i.test(msg)) {
			throw new FatalError(
				`cannot talk to session "${o.session}". Attach first:\n\n` +
					`  TOKEN=$(head -1 ~/.pi/chrome-extension-token.txt) && PLAYWRIGHT_MCP_EXTENSION_TOKEN=$TOKEN playwright-cli attach --extension=chrome\n`,
			);
		}
		throw new FatalError(`playwright-cli failed:\n${msg.slice(0, 800)}`);
	}
	if (!fs.existsSync(tmp)) throw new FatalError("no result file came back.");
	const parsed = JSON.parse(fs.readFileSync(tmp, "utf8")) as { results?: PageResult[]; blocked?: boolean };
	fs.unlinkSync(tmp);
	return { results: parsed.results || [], blocked: !!parsed.blocked };
}

const human = (n: number): string => (n >= 1024 ? `${Math.round(n / 1024)}K` : `${n}B`);
const sleepSync = (ms: number): void => {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

// Accept both "/search.json?q=x" and the full "https://linux.do/search.json?q=x".
const normalize = (u: string): string => u.replace(/^https?:\/\/linux\.do/, "") || "/";

export async function fetchAll(urlsIn: string[], o: FetchOptions): Promise<FetchReport> {
	const urls = [...new Set(urlsIn.map(normalize))];
	const log: string[] = [];
	const say = (line: string): void => {
		log.push(line);
		o.onProgress?.(line);
	};
	const noteRows: NoteRow[] = [];
	const notDone: string[] = [];
	let okCount = 0;
	let badCount = 0;
	const t0 = Date.now();

	for (let i = 0; i < urls.length; i += o.batch) {
		const batchStart = Date.now();
		const batch = urls.slice(i, i + o.batch);
		o.onProgress?.(
			`[batch ${Math.floor(i / o.batch) + 1}/${Math.ceil(urls.length / o.batch)}] sending ${batch.length} urls...`,
		);
		const { results, blocked } = runBatch(batch, o);
		const got = new Set(results.map((r) => r.url));
		for (const u of batch) {
			if (!got.has(u)) {
				badCount++;
				notDone.push(u);
				say(`FAIL none  ${u}  (page returned no result, maybe it was navigated away)`);
			}
		}
		for (const r of results) {
			const dest = targetFor(r.url);
			const abs = path.join(RAW, dest.file);
			fs.mkdirSync(path.dirname(abs), { recursive: true });

			if (!r.ok) {
				badCount++;
				notDone.push(r.url);
				const why = r.blocked
					? "  (Cloudflare blocked it, stopping the whole batch)"
					: r.skipped
						? "  (stopped, not sent)"
						: r.status
							? `  (status ${r.status})`
							: "";
				say(`FAIL ${r.status || "err"}  ${r.url}${why}`);
				if (r.error) say(`     ${r.error.slice(0, 200)}`);
				continue;
			}

			let doc: TopicDoc;
			try {
				doc = JSON.parse(r.body as string) as TopicDoc;
			} catch {
				badCount++;
				notDone.push(r.url);
				say(`FAIL !json  ${r.url}  (${human(r.bytes || 0)} of non-JSON, maybe logged out or challenged)`);
				continue;
			}

			// A 200 is not proof that the window is empty: while the site has search switched off,
			// /search.json answers 200 with an error string and no posts. Never cache that as "no results".
			if (dest.kind === "search") {
				const why = searchDisabled(doc);
				if (why) {
					badCount++;
					notDone.push(r.url);
					say(`FAIL srch  ${r.url}  (server disabled search: ${why})`);
					continue;
				}
			}

			if (dest.merge && fs.existsSync(abs)) {
				let oldDoc: TopicDoc | null = null;
				try {
					oldDoc = JSON.parse(fs.readFileSync(abs, "utf8")) as TopicDoc;
				} catch {
					say(`     (old file was corrupt, overwriting it: ${dest.file})`);
				}
				if (oldDoc) doc = mergeTopic(oldDoc, doc);
			}
			// write-then-rename: a Ctrl-C mid-write must not leave a half JSON that poisons every later run
			const tmpOut = `${abs}.tmp`;
			fs.writeFileSync(tmpOut, JSON.stringify(doc));
			fs.renameSync(tmpOut, abs);

			// A 200 is not proof that a post was deleted: an error body or a surprise shape must not poison the memo.
			const looksLikePosts = doc?.post_stream && Array.isArray(doc.post_stream.posts) && !doc.errors;
			if (looksLikePosts && /\/posts\.json$/.test(r.url.split("?")[0])) {
				const asked = new URLSearchParams(r.url.split("?")[1] || "").getAll("post_ids[]");
				const back = new Set(doc.post_stream!.posts!.map((p) => String(p.id)));
				const lost = asked.filter((x) => !back.has(String(x)));
				if (lost.length) noteRows.push({ t: "missing", id: doc.id, pid: lost });
			}

			okCount++;
			const outBytes = fs.statSync(abs).size;
			const took = r.ms != null ? `${(r.ms / 1000).toFixed(1)}s` : "?";
			const retries = (r.attempts || 0) > 1 ? `  x${r.attempts}` : "";
			say(
				`ok   ${String(r.status).padEnd(3)} ${human(outBytes).padStart(5)} ${took.padStart(6)}  ${dest.file}${dest.merge ? "  (merged)" : ""}${retries}`,
			);
		}

		if (blocked) {
			const left = urls.slice(i + o.batch);
			for (const u of left) notDone.push(u);
			say(`\n[stop] Cloudflare returned 429/403, the remaining ${left.length} urls were not sent.`);
			say(`       Wait a few minutes and rerun the same command; fetched ones are skipped automatically.`);
			break;
		}

		// The page-side limiter only knows about its own batch. Align the next batch to this one's quota
		// so a fast batch boundary cannot double the request rate.
		const quotaMs = Math.ceil(batch.length / o.rateN) * o.rateWindow;
		const spent = Date.now() - batchStart;
		if (i + o.batch < urls.length && spent < quotaMs) sleepSync(quotaMs - spent);
	}

	const seconds = ((Date.now() - t0) / 1000).toFixed(1);
	if (noteRows.length) {
		fs.mkdirSync(path.dirname(NOTES), { recursive: true });
		fs.appendFileSync(NOTES, `${noteRows.map((r) => JSON.stringify(r)).join("\n")}\n`);
	}
	if (notDone.length) {
		fs.mkdirSync(path.dirname(TODO_FILE), { recursive: true });
		fs.writeFileSync(TODO_FILE, `${[...new Set(notDone)].join("\n")}\n`);
	}
	return { ok: okCount, failed: badCount, total: urls.length, seconds, todo: notDone, log, noteRows };
}
