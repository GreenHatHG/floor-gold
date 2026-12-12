// All data/ paths in one place. ROOT is the repo root: under `bun run src/<script>.ts`,
// __dirname is src/lib, so two levels up. A script that joins data/ from its own __dirname
// instead would look OUTSIDE the repo (found by the monthly-grid rewrite: cache never hit).
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(__dirname, "..", "..");

// A profile is one data tree: terms, raw cache, state, judgements. Two search paths (e.g.
// job hunting vs side hustles) each own a profile and never touch each other's files.
// --profile is read from process.argv HERE, at module init: core files capture these
// constants at import time, before any entry-script code runs, so a setter called later
// would be too late. Every entry lists "profile" in its OptSpec so the flag is documented
// and parseArgs accepts it; this scan is the single source of truth for its value.
const DEFAULT_PROFILE = "jobs";
const PROFILES_DIR = path.join(ROOT, "data", "profiles");

const profileFromArgv = (): string => {
	const i = process.argv.indexOf("--profile");
	if (i > -1 && process.argv[i + 1]) return process.argv[i + 1];
	const eq = process.argv.find((a) => a.startsWith("--profile="));
	if (eq) return eq.slice("--profile=".length);
	return DEFAULT_PROFILE;
};

const profile = profileFromArgv();
if (!/^[a-z0-9][a-z0-9-]*$/.test(profile)) {
	console.error(`profile names are lowercase letters/digits/hyphens, got: "${profile}"`);
	process.exit(2);
}
if (profile !== DEFAULT_PROFILE && !fs.existsSync(path.join(PROFILES_DIR, profile))) {
	console.error(`no such profile: ${profile} (looked in ${PROFILES_DIR})`);
	process.exit(2);
}

export const DATA = path.join(PROFILES_DIR, profile);
export const RAW = path.join(DATA, "raw");
export const STATE = path.join(DATA, "search-state.json");
export const NOTES = path.join(DATA, "notes.jsonl");
export const INDEX = path.join(DATA, "index.jsonl");
export const TERMS = path.join(DATA, "terms.txt");
export const URLS_FILE = path.join(DATA, "urls.txt");
export const TODO_FILE = path.join(DATA, "todo.txt");
