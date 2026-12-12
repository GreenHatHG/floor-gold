---
name: side-hustle
description: linux.do side-hustle / money-making research — crawl and judge 副业/赚钱/变现 discussions with the side profile. Use when the user asks about side hustles, 搞钱, making money, passive income, AI monetization, or running the side crawl.
---

# Side hustle research (profile: side)

Everything runs with `--profile side`. Data lives in
`data/profiles/side/` — its own terms, cache, watermark, judgements. Engine
rules (session attach, exit codes, Cloudflare) live in AGENTS.md.

## Terms

`data/profiles/side/terms.txt` (one per line, `#` comments). Current set:
副业 赚钱 变现 接单 兼职 搞钱 出海 外快 一人公司 独立开发. The agent
never picks keywords ad hoc — widen or narrow by editing this file.

## The loop

```bash
bun run src/crawl.ts daily --profile side      # keeps the watermark current
bun run src/side-digest.ts --profile side --top 40        # rank cached topics
bun run src/side-digest.ts --profile side --recent 2026-06-01 --top 30
bun run src/side-digest.ts --profile side --term 接单 --min-hits 2
bun run src/digest.ts <topic_id> --chars=300 --profile side
bun run src/catchup.ts <topic_id> --profile side
bun run src/mark.ts <topic_id> --upto 45 --verdict ... --note "..." --profile side
```

`side-digest.ts` ranks by: title-term hit ×10, cross-term hits ×2, then
replies (log2). High score + many terms = central discussion; a single-term
hit often means a passing mention in an unrelated thread. Search is
full-text, so a reply saying "想搞副业" inside a 买房 topic matches too —
read the blurb before spending a fetch.

## Judging rules

The user wants real 搞钱 methods, not motivation. Judge by:

**Evidence over claims** (cite post numbers in the note): verified income
numbers with specifics (平台, 时间跨度, 流水) beat "我朋友赚了X"; a full
workflow (tools, steps, platform rules) beats a result screenshot alone.
Negative data is valuable too — honest failure reports with lessons
(e.g. topic 1884099: one year indie dev, <$1000, "营销占成败八成").

**Scam / low-value signals**: selling the method instead of using it
(知识星球 dumps, 付费教程 collections — score high on term overlap because
their file lists mention everything; treat as noise-to-avoid); private
WeChat "带你赚钱"; unverified income claims as the whole post; "closed-loop"
jargon without a platform name.

**Verdict values** for index.jsonl: `方法实 / 讲方法 / 数据少 / 噪音 / 避开`.
Notes carry the concrete numbers, e.g. `收入:3个月1w+,番茄飞卢AI同人,流程完整`.
Single-source income claims get `未验证` appended. Platform risk (封号,
policy shifts) goes in the note when the method depends on one platform.

## Reporting

Summarize for the user as: method, verified numbers (or 数据少), entry
cost, main risk, source topic id. Do not present course sellers as methods.
