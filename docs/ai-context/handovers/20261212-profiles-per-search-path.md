---
created_at: 2026-12-12
updated_at: 2026-12-12
topic: profiles-per-search-path
status: resolved
affected_modules: [src/lib/paths.ts, crawl.ts, all entry scripts, .agents/skills/]
tags: [profiles, skills, architecture, data-isolation]
---

# Profiles per search path (engine + skill split)

## 1. Context & Problem

The repo started as a linux.do job-search tool with one hardcoded `data/` tree. The user
wanted to also research 副业 (side hustles) and asked for the code to become a fixed base
("基架") with two search paths — job hunting and side-hustle — whose data never mixes,
keeping resume/checkpoint (cache + watermark) behavior. The user wants the AI to carry the
task knowledge via skills; humans maintain only the fixed code.

## 2. Pitfalls & Failed Attempts (Gotchas - DO NOT REPEAT)

- **Attempt**: `FLOOR_GOLD_DATA_DIR` env var to redirect the data tree (quick hack for the
  first side-hustle crawl).
  - **Failure Reason**: invisible in command history/logs, easy to forget, and drifts toward
    two mechanisms doing one job. User asked for its deletion; removed in commit ddcab26.
- **Attempt**: `setProfile()` setter called from entry scripts.
  - **Failure Reason**: ESM imports are top-level only (project rule), and core modules
    capture path constants (`RAW`, `STATE`, ...) at import time — a setter in the entry body
    runs too late. Resolution must happen at module init of `src/lib/paths.ts`, reading
    `process.argv` directly.
- **Attempt**: `side-digest.ts` resolving a positional dataDir with higher priority than
    `--profile`.
  - **Failure Reason**: `side-digest data/profiles/jobs --profile side` silently read the
    jobs tree (cross-profile leak). Caught by adversarial verification round 1. Rule: an
    explicit `--profile` always wins; a positional dir is only the ad-hoc fallback.

## 3. Decision & Verified Solution

- **Chosen Approach**: one engine, many paths. A path = a **profile**
  (`data/profiles/<name>/{terms.txt, raw/, search-state.json, index.jsonl, notes.jsonl}`)
  + a **skill** (`.agents/skills/<name>/SKILL.md`: commands, terms, judging rules). Entry
  scripts take `--profile <name>`, default `jobs`. Adding a search path needs zero code
  changes.
- **Key Changes**: `src/lib/paths.ts` (argv scan at module init, name validation
  `^[a-z0-9][a-z0-9-]*$`, nonexistent non-default profile → exit 2), `--profile` in every
  entry's OptSpec + HELP, data migrated to `data/profiles/jobs/`, side crawl seeded into
  `data/profiles/side/`. Verified by 3 adversarial rounds (round 3 PASS).
- **Minimal Code / Command Reference**:
  ```bash
  bun run src/crawl.ts daily                  # jobs (default)
  bun run src/crawl.ts daily --profile side   # another data tree
  ```

## 4. Hard Constraints for Future AI

- ALWAYS resolve profile only through `src/lib/paths.ts` at module init — never add a second
  profile mechanism (env var, setter, per-script flag parsing).
- ALWAYS keep skill files (`SKILL.md`) as the single home of judging criteria and term
  knowledge per path; AGENTS.md stays engine-only.
- NEVER let a positional dir argument override an explicit `--profile`.
- ALWAYS pass `--profile <name>` on every command of a non-default path, including
  digest/catchup/mark (data separation is per-command, not per-session).
