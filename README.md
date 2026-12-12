# linux.do search

Crawls and filters linux.do posts for job hunting and side-hustle research. The scripts
talk to the Discourse JSON API through your logged-in Chrome (`playwright-cli` attach)
and only move data. Whether a post is worth reading is judged by an AI agent, not by
the scripts.

The full AI-agent documentation (usage steps, data contracts, traps we hit) lives in
[AGENTS.md](AGENTS.md).

## What it does

One crawl round a day: for each keyword in `data/profiles/<name>/terms.txt`, it searches
linux.do in weekly slices and saves the results to that profile's `raw/` directory.
After that, the AI summarizes each post and records its verdict in the profile's
`index.jsonl` for later review.

Each search path has its own profile and data tree. The default `jobs` profile finds job
posts; the `side` profile finds side-hustle discussions. Pass `--profile side` to any
entry script to use the side-hustle data tree.

## Quick start

1. Log into linux.do in Chrome, then attach playwright-cli:

```bash
TOKEN=$(head -1 ~/.pi/chrome-extension-token.txt) && PLAYWRIGHT_MCP_EXTENSION_TOKEN=$TOKEN playwright-cli attach --extension=chrome
```

If fetches fail right after attaching, open `https://linux.do` once in the attached tab
(`playwright-cli -s=chrome goto https://linux.do`) — cold-start quirk. Do this **before starting
a crawl run**. While a crawl is running, never drive the attached tab: `eval` fetches run inside
that page, and one navigation kills the whole batch with `Execution context was destroyed`.

2. First job-search run (or far behind):

```bash
bun run src/crawl.ts bootstrap --profile jobs
```

3. Then once a day:

```bash
bun run src/crawl.ts daily --profile jobs
```

For side-hustle research, use its own profile and ranked topic digest:

```bash
bun run src/crawl.ts bootstrap --profile side   # first run only
bun run src/crawl.ts daily --profile side
bun run src/side-digest.ts --profile side --top 40
```

A non-zero exit usually means Cloudflare blocked us: wait a few minutes and rerun the
SAME command. The cache makes reruns almost free.

## Review and judge topics

After a green crawl, list new topics and replies, then read and mark them:

```bash
bun run src/pending.ts --top=20 --profile jobs
bun run src/digest.ts <topic_id> --chars=200 --profile jobs
bun run src/catchup.ts <topic_id> --profile jobs
bun run src/mark.ts <topic_id> --upto 45 --verdict 中性 --note "..." --pub 2026-06-01 --profile jobs
```

The first topic fetch usually contains only about 20 floors. Run `catchup.ts` before
judging a longer thread. `mark.ts` records how far you read separately from your verdict;
`--pub` records the posting date so old openings stay visible in `pending` and `digest`.
Use the same commands with `--profile side` for side-hustle topics.

Judging rules and keywords live in the matching skill, not in the scripts:

- [Job search](.agents/skills/job-search/SKILL.md) (`jobs`)
- [Side hustle](.agents/skills/side-hustle/SKILL.md) (`side`)

## Environment

- [Bun](https://bun.sh) runs `src/*.ts` directly, no build step.
- `npm run check` formats the code and checks types.
- All data sits in `data/profiles/<name>/` at the repo root (not committed).

## Code layout

```
src/crawl.ts           AI entry point: bootstrap / daily loop
src/search.ts          CLI: which week windows are missing (prints URLs, sends nothing)
src/fetch.ts           CLI: batch-fetch URLs into the active profile
src/pending.ts         CLI: new topics, new replies, and reading in progress
src/digest.ts          CLI: one topic file → short text digest
src/catchup.ts         CLI: fetch all missing floors of one topic
src/mark.ts            CLI: record read progress, verdict, note, and posting date
src/side-digest.ts     CLI: rank cached side-hustle topics
src/cli/               importable CLI logic (no exit, no printing)
src/core/              importable core logic (no exit, no printing)
src/lib/               paths, arg parsing, naming rule, JSON types
```

Every script explains itself with `-h` / `--help`. Design rules live in AGENTS.md.
