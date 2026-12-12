---
name: job-search
description: linux.do job-hunt loop — crawl job postings (内推/社招/招聘/远程) and judge them human-culture first. Use for anything about job hunting, job postings, 内推, offers, the jobs crawl, or judging job threads in this repo.
---

# Job search (profile: jobs)

Everything runs against the `jobs` profile. The flag is optional (jobs is the
default) but always pass it for clarity: `--profile jobs`. Data lives in
`data/profiles/jobs/` — terms, cache, watermark, judgements. Engine rules
(session attach, exit codes, Cloudflare) live in AGENTS.md; this skill only
holds the jobs-specific knowledge.

## Terms

The agent never picks keywords — terms live in `data/profiles/jobs/terms.txt`
(one per line, `#` comments). To widen or narrow, edit that file, never the
commands. A term that saturates 10 search pages needs narrowing with a
`#非我莫属` style category filter.

## The loop

```bash
bun run src/crawl.ts bootstrap --profile jobs   # first ever run, or weeks behind
bun run src/crawl.ts daily   --profile jobs     # every day after; advances its own watermark
```

After a green run, judge:

```bash
bun run src/pending.ts   --top=20 --profile jobs     # unopened / new replies / reading in progress
bun run src/digest.ts <topic_id> --chars=200 --profile jobs
bun run src/catchup.ts <topic_id> --profile jobs     # floors 21+ the local copy is missing
bun run src/mark.ts <topic_id> --upto 45 --verdict 中性 --note "..." --profile jobs
```

A first `/t/<id>.json` only returns ~20 floors; `posts_count` far above 20
means unread evidence may exist — run `catchup.ts` before judging, then
`digest --new` after `mark.ts --upto`. Append-only, last line wins. Watch
crawl stderr for `WARNING ... filled all 10 search pages`.

## Judging: human-culture first (the user's standing requirement)

The #1 filter is companies that 把人当人 — NOT salary, NOT prestige. The user
has been gap-ed for a long time; a humane first job back matters more than
compensation.

**Positive signals** (cite post numbers in the note): public retention data
("入职X人X人在岗"), "不会裁人" written into the JD, explicit overtime pay,
no-algorithm-interview promises ("不考手撕"), OP answering salary questions
directly, OP helping candidates track progress, transparent company name +
salary in the JD.

**Red flags**: OP calls the job "牛马岗" even jokingly; same role reposted
with LOWER pay; "一周上手" style no-training expectations; absurdly wide
salary range (40–100K); JD is only an image + personal WeChat; OP dodges the
company name or salary; commenters identify the "外企" as 外包; reply silence
after direct salary questions.

**Verdict values** for index.jsonl: `人味强 / 中性 / 人味弱 / 信号不足`, plus
`避开` for red flags. The verdict judges hiring signals only — read coverage
is `read_upto` vs highest floor, never conflate the two. One line of evidence
per note, e.g. `org:公开留存6人4人在岗`. Single-source claims get `未验证`.

**City exclusion (standing requirement)**: 北京 / 上海 / 深圳 / 广州 are
excluded — verdict `避开` regardless of signals. Remote jobs always
acceptable (note base city for reference). Ambiguity ("可北京驻场/远程")
stays judgeable if a non-excluded option exists — note the constraint.
