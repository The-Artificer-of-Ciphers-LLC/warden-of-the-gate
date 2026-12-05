# Talk Research: "Stop Prompting, Start Delegating" — Ross Cefalu and Dex Horthy, Factory

**Source:** AI Engineer Code Summit 2026 (San Francisco), Day 1, Tuesday 10 November 2026, 10:10 to 11:10 am, Workshop Room 4, billed as a hands-on workshop ([programme entry](https://aiewf.app/sessions/s0094)). Posted on the AI Engineer YouTube channel on 2026-12-04, about 61 minutes (date and length from third-party listings; YouTube's page was not readable here).
- Video: https://www.youtube.com/watch?v=OU0iA4Xo3Xw
- Transcript: [sources/cefalu-horthy-stop-prompting-start-delegating-transcript.md](sources/cefalu-horthy-stop-prompting-start-delegating-transcript.md). No caption times could be read, so this note cites its segment labels **[S1]** to **[S20]**, which follow the chapter list in the video description (start times given once below).

**Speakers:** Ross Cefalu, Member of Technical Staff at Factory (the only speaker on the programme); Dex Horthy, Member of Technical Staff at Factory, formerly HumanLayer ([speaker page](https://ai.engineer/code/2026/llms-full.txt)), who takes the stage from about [S9] and answers much of the Q&A. Both work for the vendor of the product shown, so every "this works" is also a product claim. The [Horthy 12-rules note](TALK-HORTHY-12-RULES.md) covers his separate keynote; the programme slot "12-Factor-Factories" on 12 November matches the title that note records, but that match is not confirmed.
**Researched:** 2026-12-04.
**Confidence:** HIGH for what the talk says (complete auto-caption copy, one copy only; recognition errors remain). MEDIUM for the product description, which matches Factory's own documentation where checked. LOW as outcome evidence: every number is an anecdote (100 PRs in a day, 10 to 40 agents, 37 PRs one morning, a week-long Go rewrite) and the talk reports no measurement. It is a product workshop, not a study.

> **Status: PROPOSED.** Nothing here changes code. No PRD or ADR text is changed: the talk mostly confirms rules Warden already has, and the parts that conflict with Warden's design are recorded under "What not to take". See "Proposed PRD and ADR updates".

Chapter start times: [S1] 0:00; [S2] 1:33; [S3] 3:30; [S4] 9:11; [S5] 11:47; [S6] 16:07; [S7] 18:14; [S8] 21:46; [S9] 24:27; [S10] 29:06; [S11] 34:14; [S12] 36:21; [S13] 39:27; [S14] 42:00; [S15] 47:01; [S16] 49:53; [S17] 51:50; [S18] 54:44; [S19] 55:53; [S20] 58:32.

---

## Why this talk matters to Warden now

Warden's design is the opposite bet to the one shown: serial items, fresh bounded sessions, one open factory implementation PR, deterministic code choosing what runs, and a model that proposes while the writer disposes. This talk is a vendor's account of the other bet (a model "engineering manager" that fans work out to many long-lived agents) from the people who sell it. It is useful for the failures they report, not for the architecture: the orchestrator's output is volume, and the talk's own problems are review volume, stale shared notes and CI thrash. Those are the problems the owner's existing caps and attention rules address.

Two earlier notes read Factory people: [Lloyd](TALK-FACTORY.md) is Warp (a different company despite the file name), and [Horthy](TALK-HORTHY-12-RULES.md) is the anti-slop keynote. This note does not repeat them.

## What the speakers claimed (with segment citations)

### The product and its pitch [S1-S5]
- **Work Streams** is Factory's successor to **Missions** ("we launched that in January") for long-running agent work, built on Droid, Factory's coding agent [S1].
- A work stream is a chat with an **orchestrator** that acts as an "engineering manager": it decides sub-agent versus new task and how to split PRs. Humans "are not completely out of the loop"; they set direction and scaffolding and can drop into any agent ("founder mode") [S2].
- Five starter workflows plus custom: core development partner (bug backlog), vulnerability discovery and remediation (some fixes auto-merged, the engineer "just there to click approve"), migrations ("weeks at a time", heavy planning then validation loops), automated research ("hill climbing" on a measurable objective), and AI development automation (almost every Factory PR goes through a personal review work stream) [S3].
- Less prescriptive instructions gave "the most interesting results", "obviously with guardrails" [S4]. Compute can mix BYOM machines, cloud sandboxes and a local machine [S4-S5].
- The orchestrator's tools are, "representative, not exact": create agent, ask what an agent is doing, receive a message, interrupt, create an automation. It "should not be doing any work" itself [S5]. Best results come from fanning out "10, 20, 30, 40" agents, each on its own machine [S5].

### Shared folder, PRs and automations [S6-S7]
- A **shared folder** holds plans, notes, handoffs and learnings; agents treat it as source of truth and use it to talk to each other. There are "fun race conditions" they claim to have handled; agents notice stale notes and ask the author to update [S6].
- The Missions lesson: coherence is hard as the objective gets less defined ("make the product better"), and the first Work Streams version had no PR handling and "ended up with a lot of draft pull requests that were not merged" [S6].
- The output is pull requests, reviewed in-app with walkthroughs and semantic diffs, because a stream can produce "hundreds of PRs potentially a day" [S6-S7].
- **Automations** (cron, webhooks) live inside the stream; the orchestrator can propose and create them and "will ask for your approval" depending on how hands-on the user wants to be [S7].

### Dex's demo and the building blocks [S9-S11]
- A stream running two weeks: 22 merged PRs, 5 drafts, 2 open. Its rule is two open PRs at a time because "the CI team told me that we should stop thrashing all the review bots" [S9].
- The orchestrator goes back to the PRD agent on its own whenever development hits a surprise, so the description of what is being built stays current [S9].
- The "main building blocks you need to run a giant agent swarm": manage many workers, wake them on a schedule or event, share context and memory [S10]. Each agent runs in its own VM from a pre-baked template; the demo's orchestrator asked an agent to stop polling because it had made an automation that pings it [S10-S11].
- Dex uses the open RPI skill (humanlayer/skills) for research, PRD, tech design and slices; Work Streams is "building blocks, not an opinionated process" [S10, S16].

### Review at scale [S12-S16, S19]
- Upfront planning "matters more on a team of 50 engineers" [S12].
- PR walkthroughs regroup a diff by product change, then architecture, then semantic diff, instead of alphabetical file order, and a UI change gets a validation PR with a recorded video of the new behavior [S13]. The walkthrough is mostly AI-generated; the diff itself is real [S15].
- Cefalu keeps an opinionated review work stream for the "core files that matter"; a detection-pattern file of the mistakes he keeps catching feeds an automation that updates the repository's skills [S14].
- Repeated human review comments should become lint rules (Oxlint named); Factory banned `useEffect` by lint rule [S14]. Linters are "necessary but not sufficient"; AI review catches low-hanging defects but "is not sufficient" for a well-architected system [S15].
- Keep specs and code aligned with small daily loops (compare built work with the spec, fix the spec or the code, surface new decisions) instead of one giant prompt [S16].
- PR review is "definitely the biggest bottleneck": one engineer sent Cefalu 37 PRs in a morning [S19]. Asked how a skill change is evaluated, the answer was performance baselines in that case and "measure everything", not a general method [S19].

### Environments and limits [S15, S17-S20]
- Concepts work "within the Factory system", with Droid, not other harnesses [S15].
- Worktrees "don't scale" past 30 to 50 agents: ports collide, memory runs out, performance measurements get noisy; cloud sandboxes avoid it [S17].
- Non-technical use (a sales stream per account; finance as the second-highest token spender) [S18]. Multi-user streams are planned [S20]. A blog post is said to hold the benchmarks; no figure given [S20].

## Verified against primary sources

Checked 2026-12-04. First-party means Factory's own docs, repos and posts; they are also vendor claims.

| Claim | Check | Result |
|---|---|---|
| Venue, date, billing [S1] | https://aiewf.app/sessions/s0094; https://ai.engineer/code/2026/llms-full.txt | **Confirmed.** 10 November, 10:10 to 11:10, Workshop Room 4; only Cefalu is listed, Horthy is not on that entry. |
| Work Streams exists with orchestrator, agents, machines, shared folder, PRs [S2, S5-S6] | https://docs.factory.com/workstreams/overview | **Confirmed.** Docs say generally available on every plan; use it for work "too big for one session"; it "uses more tokens than a single session". Docs frame Missions and workstreams as alternatives (a mission can be carried into a workstream), not a strict replacement. |
| Missions "launched in January" [S1] | https://factory.com/news/missions (2026-02-26) | **Partly contradicted.** The public announcement is 26 February; the post says Factory had run it internally and with early customers since mid-January. |
| Missions design: orchestrator delegates, independent validators judge, validation contract before features | https://factory.com/news/missions-architecture (2026-04-10) | **Confirmed as Factory's description of Missions**, and consistent with "the orchestrator should not do any work" [S5]. Not evidence about Work Streams specifically. |
| Orchestrator creates automations after approval [S7] | https://docs.factory.com/workstreams/automations.md | **Confirmed**: the orchestrator "may also propose an automation and create it once you agree"; agents can create automations too. Webhook triggers are "in private preview" ([product page](https://factory.com/product/automations)), consistent with Horthy's "planned" hedge [S10]. |
| Orchestrator and agents are autonomous [S2, S5] | https://docs.factory.com/api-reference/sessions ("Start a workstream") | **Confirmed for the API**: "The orchestrator runs at High autonomy, so it runs commands without asking for approval", agents at its level, capped by organization policy. The interactive default is the user's own autonomy level, capped the same way. |
| Shared folder, race conditions solved [S6] | https://docs.factory.com/workstreams/shared-folder | **Folder confirmed** (synced across machines; text files up to 256 KB; 10,000 documents and 500 MB by default; secret-looking files skipped on upload). **Conflict handling not documented in the pages read**; "solved" is unverified. |
| Orchestrator tool list [S5] | Speaker says "not the exact tools" | **Not checked**; the speaker disclaims it. |
| Orchestrator model plus worker model only; cascade to cheaper models [S8] | Not checked against docs | **Unverified.** |
| "Factory has a really good open source Oxlint rules repo" [S14] | https://github.com/Factory-AI/eslint-plugin | **Corrected.** The repo is an ESLint plugin (not Oxlint), says it is "fully AI-generated", "not planned to be actively maintained", and recommends **not** importing it but adapting its rules. Whether it loads under Oxlint was not tested. Resolves the "not looked up" row in the [Horthy note](TALK-HORTHY-12-RULES.md). |
| Factory banned `useEffect` by lint rule [S14] | https://mcpservers.org/agent-skills/factory-ai/no-use-effect ; https://github.com/factory-ai/factory-plugins ; the lint rule is `no-restricted-syntax`; origin cited as an Alvin Sng post | **Confirmed** (skill and rule exist, with a `useMountEffect` escape hatch). The ESLint plugin's rule is the narrower `no-use-effect-in-hooks`. |
| "Lint first response": codify review lessons as rules [S14] | https://factory.com/news/using-linters-to-direct-agents (Alvin Sng, 2025-09-05) | **Confirmed**: lessons from a bug, review or incident are codified as a rule and "lint green" is the merge gate. |
| "Dylan McElroy, principal engineer at Cloudflare" and his rule set [S14] | https://github.com/dmmulroy ; https://github.com/dmmulroy/anti-slop | **Name corrected, employer not confirmed.** The caption "Dylan McElroy" most likely means Dillon Mulroy (`dmmulroy`), whose pinned repo is "Opinionated Oxlint rules for rejecting low-evidence TypeScript and JavaScript patterns". His profile now lists Anthropic; Cloudflare is not stated there. The rule count (about 100 in the Horthy talk; 23 on the page per the Horthy note) is unresolved. |
| RPI skill in humanlayer/skills, all stages in one skill [S10] | https://github.com/humanlayer/skills ; https://docs.humanlayer.com/reference/skills-workflows | **Confirmed.** One `rpi` skill; phases include research questions, research, design discussion, outline, implementation, PR; "each phase works in a fresh session by default". |
| "Benchmarks" blog post for the architecture [S20] | https://factory.com/news/what-it-takes-for-coding-agents-to-complete-large-software-tasks (2026-08-27) | **Likely the closest first-party post; the speaker did not name it.** It measures a Missions-style system (orchestrator, implementer, independent validator that builds the completion standard first) on ProgramBench: one task went from 36 to 90 percent behavioral parity; per-model medians rose (for example 56.7 to 89.3). One campaign per cell, not compute-matched (the example used 14 times the credits), self-reported. It does not test Work Streams, and the speaker gave no figure. |
| 100 PRs a day, 10 to 40 agents, 37 PRs, 22 merged PRs, 100,000 lines of Go in a week, finance head's token rank [S3, S5, S9, S17-S19] | None available | **Unverified anecdotes.** |
| An earlier talk "why software factories fail" by Horthy [S12] | Not found in the sources read | **Unresolved**; the title is the audience member's. |

## Against Warden's code on main

| Talk | Warden today | Verdict |
|---|---|---|
| Model orchestrator chooses what runs, creates agents and automations [S2, S5, S7] | Scan selection is code: `packages/warden/src/scan/select.ts` picks items by caps and urgency; items run serially in fresh sessions; the router never decides authority (PRD §2 scan rules, ADR 0019) | **Do not take.** Same reason as Dodds's deterministic loop. |
| Orchestrator at High autonomy; "approve" is the final gate [S3, API docs] | Tiered autonomy; merge gates are evidence, not model output (ADR 0008) | **Do not take.** |
| Fan out 10 to 40 agents [S5, S17] | `maxFactoryImplementationPrs` defaults to 1 (`packages/warden/src/config/defaults.ts:36`; enforced in `scan/select.ts:26`; PRD §2 "limit of one open factory implementation PR") | **Talk supports the cap**: the first Work Streams version produced unmerged drafts [S6], the owner of the demo stream limits itself to two open PRs because review bots thrashed [S9], and a teammate's 37 PRs "will not scale" [S19]. The same earlier finding sits in SUMMARY ("140 parallel agents ... not adopted"). |
| Shared folder as source of truth that agents write and read [S6, S11] | Sessions are fresh; Warden's own earlier comments, cards and summaries are untrusted context for later sessions (PRD §3 [R]); the ledger is the state | **Do not take.** The talk concedes races and stale notes and relies on agents "noticing" [S6]; that is the path the PRD §3 [R] rule covers (model prose is never evidence; state comes from validated ledger records), which is the rule the Horthy note's candidate 5 proposed. |
| Fewer instructions give better results [S4] | Features need an approved contract (ADR 0015); acceptance tests are frozen (ADR 0014) | **Do not take.** Cefalu qualifies it himself: "obviously with guardrails", "unless you specifically know" [S4]. Missions' own design writes the validation contract first. |
| Repeated review comments become lint rules; skills updated from review patterns [S14] | Retro: "prefer design prevention, then static rules, behavioral checks, then prose"; ratchet for new static rules (PRD §5 Retro; §7 [R]); Retro proposes and never edits its own authority | **Confirms the direction, no change.** The unattended part (an automation rewriting skills with no qualification) conflicts with ADR 0022 and ADR 0018; Cefalu's answer on evaluating skill changes was "measure everything" [S19]. |
| Orchestrator-created cron and webhook automations [S7, S10] | "Weekly retrospection is an operating cadence, not a hidden scheduled AI daemon"; manual bounded scans; deterministic Actions intake | **Do not take.** One neighbour fact: Factory pauses an automation after five consecutive failed scheduled runs ([product page](https://factory.com/product/automations)), which resembles Warden's stop controls and operation retry budget; nothing to add. |
| Walkthrough regrouped by product, architecture and semantic change; video validation [S13] | Decision cards carry evidence and diffs; attention classes (`read-before` inlines the full diff, ADR 0020); card-format ideas are in the Ronacher note | **No change.** Reordering a diff is a presentation choice with no gate effect; video needs a UI to record, which the pilot repo (a CLI and library) lacks. |
| AI review "necessary, not sufficient"; linters plus human judgment [S15] | ADR 0008, 0016, 0021: independent executor evidence, cross-family review, mutation checks | **Confirms.** |
| Daily loop comparing built work with the spec [S16] | Sweep and Retro; promise checks (ADR 0023) | **Confirms**; smaller loops match fresh bounded sessions. |
| Worktrees "don't scale"; cloud sandboxes [S17] | "A worktree alone is not isolation"; real OS or container boundary (PRD §3, ADR 0004) | **Consistent but a different concern.** The talk's reasons are ports, memory and noisy measurements; Warden's are security. Serial runs avoid both. |
| Model cascade: strongest at the top, cheaper below [S8] | The owner alone changes the model; a new model starts paused (ADR 0022) | **No change.** |

## What not to take

- A model orchestrator with spawn, interrupt and automation tools; High-autonomy defaults; unattended skill or lint updates.
- Shared notes that sessions write and trust, or agents steering each other mid-run.
- Parallel fan-out, PR volume as a success signal, and any figure from the talk as a target.
- Product dependencies: Work Streams works only with Droid, and Factory's ESLint plugin tells readers not to import it.

## Proposed PRD and ADR updates

**None.** Nothing in the talk changes a decision.

- **Fan-out cap, untrusted agent prose, static-rules-first Retro, ratchet, attention classes and the worktree-is-not-isolation rule** already exist (PRD §2, §3 [R], §5, §7 [R]; ADR 0004, 0008, 0014, 0015, 0020, 0022). The talk is weak support for them, and no wording sharpens by citing it.
- **Walkthrough or semantic-diff cards** would be a presentation feature without a gate effect or any Warden evidence of need; the talk's evidence is a demo.
- **A new ADR** would have to rest on the talk's numbers or on a new failure mode. It has neither: the numbers are anecdotes and the failure modes (unmerged drafts, review-bot thrash, PR volume) are what the one-PR cap prevents.

## Unverified (speaker claims taken as claims only)

- All counts in the demo and Q&A (PRs per day, agents per stream, lines migrated, token rankings).
- That Factory "solved" shared-folder races, that auto-merge is used on vulnerability fixes, and the model-cascade constraint.
- Dillon Mulroy's employer, the rule count of his repository, and "Jev plugin" (a natural-language Oxlint rule plugin): not identified.
- Whether the Aug 27 benchmark post is the one the speaker meant, and whether its ProgramBench gains transfer to Work Streams.

## Open threads

- If the owner wants the walkthrough idea tested, the cheapest check is whether maintainers ask for it on real cards after live use (a Retro question), not a build now.
- Open the Work Streams docs on conflict handling and the Droid model settings page to settle the two "not documented in the pages read" rows.

## Validation 2026-12-04

The claim "no decision change" holds. Checked on `main`: `maxFactoryImplementationPrs` defaults to 1 (`config/defaults.ts:36`) and is enforced in `scan/select.ts:26`; ADR 0015, 0008, 0014, 0022 and PRD sections 2, 3 [R], 5 and 7 say what this note says they say; nothing in them cites a limit this talk contradicts. The one adjacent candidate, static-rules-first Retro with an owner for each rule, is now concrete in proposed [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) (from the Jain talk), which keeps this note's boundary: no unattended rewrite of rules or skills.
