#!/usr/bin/env bun
// Rank topics found by the side-hustle crawl. Reads only the temp crawl dir, sends nothing,
// writes nothing — analysis of what money-making discussions actually exist in the cache.
const HELP = `side-digest.ts — rank the side-hustle crawl cache, print a digest per topic.

Reads <dir>/raw/search/*.json only. No network, no writes.

Usage:
  bun run src/side-digest.ts --profile side --top 40
  bun run src/side-digest.ts [dataDir] [options]     ad-hoc dir instead of the profile tree

Options:
  --profile NAME   data profile to use (default jobs; lives in data/profiles/<name>/).
                   Always wins over a positional dataDir.
  [dataDir]        optional ad-hoc crawl dir (with raw/search/ inside). Only used when
                   --profile is absent; omitted: the profile (or default) data tree.
  --term 副业       only topics whose title contains this term
  --min-hits 2     only topics hit by at least N distinct terms (default 1)
  --recent 2026-06-01  only topics created after this date
  --top 30         how many topics to print (default 30)

Ranks by: title-term hit ×10 + cross-term hits ×2 + log2(1 + replies), so topics titled
with the term, hit by many terms, and actively discussed win.
  -h | --help      this text

Exit codes: 0 ok · 1 dataDir missing or no search cache · 2 bad usage
`;

import fs from "node:fs";
import path from "node:path";
import { parseOrExit, showHelp, showUsage } from "./lib/cli";
import { FatalError } from "./lib/fatal";
import { DATA } from "./lib/paths";

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) showHelp(HELP);
const { opts, args } = parseOrExit(
	argv,
	{ term: "value", "min-hits": "value", recent: "value", top: "value", profile: "value" },
	"side-digest.ts",
);
if (args.length > 1) showUsage(HELP, "side-digest.ts");
// an explicit --profile always wins; a positional dir is only the ad-hoc fallback
// (outside data/profiles/). Silently preferring the positional would read the wrong
// tree when both are given — caught by verification.
const dataDir = args.length === 1 && opts.profile === undefined ? path.resolve(args[0]) : DATA;

// the search filenames carry the term: 副业_after_2023-01-01_before_2023-01-08.json

// topicId -> aggregated info from every window file of every term
interface TopicInfo {
	title: string;
	postsCount: number;
	highestPost: number;
	createdAt: string;
	terms: Set<string>;
	blurb: string;
}
const topics = new Map<number, TopicInfo>();

try {
	const files = fs.readdirSync(path.join(dataDir, "raw", "search"));
	if (!files.length) throw new FatalError(`no search cache in ${path.join(dataDir, "raw", "search")}`);
	for (const f of files) {
		if (!f.endsWith(".json")) continue;
		const term = f.split("_")[0];
		let doc: {
			posts?: { topic_id?: number; blurb?: string }[];
			topics?: {
				id: number;
				title?: string;
				posts_count?: number;
				highest_post_number?: number;
				created_at?: string;
			}[];
		};
		try {
			doc = JSON.parse(fs.readFileSync(path.join(dataDir, "raw", "search", f), "utf8"));
		} catch {
			continue;
		}
		const meta = new Map<
			number,
			{ title?: string; posts_count?: number; highest_post_number?: number; created_at?: string }
		>();
		for (const t of doc.topics || []) meta.set(t.id, t);
		const seen = new Set<number>();
		for (const p of doc.posts || []) {
			if (p.topic_id === undefined || seen.has(p.topic_id)) continue;
			seen.add(p.topic_id);
			const m = meta.get(p.topic_id);
			let info = topics.get(p.topic_id);
			if (!info) {
				info = {
					title: m?.title || "",
					postsCount: m?.posts_count || 0,
					highestPost: m?.highest_post_number || 0,
					createdAt: m?.created_at || "",
					terms: new Set(),
					blurb: "",
				};
				topics.set(p.topic_id, info);
			}
			info.terms.add(term);
			info.postsCount = Math.max(info.postsCount, m?.posts_count || 0);
			info.title ||= m?.title || "";
			info.createdAt ||= m?.created_at || "";
			info.blurb ||= typeof p.blurb === "string" ? p.blurb : "";
		}
	}
} catch (e) {
	if (e instanceof FatalError) {
		console.error(`\n[stop] ${e.message}`);
		process.exit(1);
	}
	throw e;
}

const TERMS = [...new Set([...topics.values()].flatMap((t) => [...t.terms]))].sort();
console.error(`cache: ${topics.size} unique topics, terms seen: ${TERMS.join(" ")}`);

// ---- filter + rank ----
const termFilter = typeof opts.term === "string" ? opts.term : undefined;
const minHits = Number(opts["min-hits"] ?? 1) || 1;
const recent = typeof opts.recent === "string" ? opts.recent : undefined;
const TOP = Number(opts.top ?? 30) || 30;

let rows = [...topics.entries()];
if (termFilter) rows = rows.filter(([, t]) => [...t.terms].includes(termFilter) || t.title.includes(termFilter));
if (recent) rows = rows.filter(([, t]) => t.createdAt >= recent);
if (minHits > 1) rows = rows.filter(([, t]) => t.terms.size >= minHits);
const scoreOf = (t: TopicInfo): number => {
	const titleHit = TERMS.some((w) => t.title.includes(w)) ? 10 : 0;
	return titleHit + t.terms.size * 2 + Math.log2(1 + t.postsCount);
};
rows.sort((a, b) => scoreOf(b[1]) - scoreOf(a[1]));

console.error(`${rows.length} topics after filtering`);
console.log("score terms replies date       id      title");
for (const [id, t] of rows.slice(0, TOP)) {
	const termList = [...t.terms].join("+");
	const blurb = t.blurb.replace(/\s+/g, " ").slice(0, 80);
	console.log(
		`${scoreOf(t).toFixed(1).padStart(5)}  ${termList.padEnd(16)} ${String(t.postsCount).padStart(4)}  ${t.createdAt.slice(0, 10)}  ${String(id).padEnd(8)} ${t.title}`,
	);
	if (blurb) console.log(`      ↳ ${blurb}`);
}
if (!rows.length) console.log("(nothing matched the filters)");
