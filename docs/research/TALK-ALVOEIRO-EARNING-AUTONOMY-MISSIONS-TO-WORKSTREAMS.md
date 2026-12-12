# Talk Research: "Earning Autonomy: From Missions to Workstreams" — Luke Alvoeiro, Factory

**Source:** AI Engineer YouTube channel; page metadata gives publish date 2026-12-12 and length 947 s (15:47).
- Video: https://www.youtube.com/watch?v=PEkRWqhBbl4
- Title and channel from YouTube oEmbed (https://www.youtube.com/oembed?url=https://youtu.be/PEkRWqhBbl4&format=json): title as above, channel "AI Engineer". Date and length from the watch page's embedded player data, read with curl on 2026-12-12 (not played).
- Description (read from the watch page) lists nine chapters: 0:00 software factory; 2:09 what Missions taught; 3:55 an operating system for coding agents; 5:45 scalable sandbox environments; 6:54 Workstreams: goals, identity and orchestration; 9:28 earning autonomy one checkpoint at a time; 10:18 shared memory and agent collaboration; 11:30 validation and learning from production; 13:31 Workstreams in production and choosing a signal. Speaker links: https://github.com/lukealvoeiro and https://docs.factory.com/workstreams/overview.

**Speaker:** Luke Alvoeiro, Factory. An AI Engineer speaker page describes him as a technical and product lead at Factory who works on Missions (https://www.ai.engineer/speakers/luke-alvoeiro, via search result; that page lists only his earlier Europe talk). Not verified further.
**Researched:** 2026-12-12.
**Transcript status: NOT OBTAINED.** yt-dlp is not installed. The English auto-caption track is listed on the watch page, but its timedtext URL returned an empty body to curl. The ai.engineer reading-edition URL guessed for this video returned 404. No slides were found. This note therefore rests on the video description and chapter titles, and on Factory's own documentation. **What the speaker said in the talk is unknown; no claim below is attributed to a spoken sentence.**
**Confidence:** HIGH that the description and chapter titles are as quoted. MEDIUM for the Factory product facts (first-party docs, vendor claims, one example run). LOW for the talk's content beyond its title, description and chapters: unknown.

---

## Why this note exists, and its limit

The description frames one thesis: an always-running coding agent "still needs a way to earn trust"; human checkpoints are relaxed "as the work proves reliable"; the emphasis is "measurable quality and accountable autonomy". That is the same question as Warden's tiered autonomy (ADR 0008), so the talk is worth a note. Without a transcript, the note can only say what the sources behind it show. It should be upgraded when a transcript is available (the owner can paste the transcript-panel text into `docs/research/sources/`, as for earlier notes).

## What the description and chapters say (the only talk-level claims available)

1. Factory moved from Missions to Workstreams: persistent goals with agent teams, shared memory and scalable sandbox environments (description).
2. The path runs from incoming signals to specifications, pull requests and validation (description).
3. Human checkpoints can be relaxed as the work proves reliable (description; chapter 9:28).
4. Quality is to be measurable and autonomy accountable (description).
5. The last chapter is about choosing a signal for a Workstream (chapter 13:31). What "signal" means in the talk is unknown; Factory's Workstreams page does not name a signaling system (below).

All five rest on the description only.

## Checked against Factory's first-party documentation

| Claim | Source | Result |
|---|---|---|
| A Workstream is a goal given to an orchestrator that splits work across agents and returns pull requests; orchestrator plus Droid agents; shared folder; machines (cloud, Droid Computer, current computer); automations for recurring work | https://docs.factory.com/workstreams/overview (WebFetch summary, 2026-12-12) | Confirmed as documentation. |
| "A workstream starts with a conversation", while "Missions plan features and milestones up front" | same | Confirmed as documentation. |
| Autonomy: starts at the user's default level, capped by organization policy; agent-profile workstreams start at High, also capped. Checkpoints are the "Waiting on you" queue plus review of PRs and files; no separate approval gates described | same | Confirmed. No rule for relaxing checkpoints by track record is documented on that page. The mechanism for "earning" autonomy is **unknown**. |
| Validation beyond CI status is not described for Workstreams | same | Confirmed absent from that page. The description's "validation" chapter may cover more: unknown. |
| Missions: orchestrator writes a validation contract before any feature; workers implement serially, tests first; independent validators (scrutiny, user-testing) decide; validators report but do not fix; blocked runs halt and return to the user | https://factory.com/news/missions-architecture (WebFetch summary) | Confirmed. One example run (Slack clone): 16.5 h, 185 agent runs, 778.5M tokens, 61 features of which 21 were fix features (34.4%), 81 validator issues of which 65 blocking; self-reported, single run. |
| "Tests written after implementation don't catch bugs. They confirm decisions." | https://ai.engineer/talks/ow1we5PzK-o-production-multi-agent-architecture (his earlier talk, not this one) | Confirmed as that talk's abstract wording. |
| An "autonomy maturity model" exists as a Factory white paper (five levels) | https://factory.com/maturity-model/factory-autonomy-maturity-model-whitepaper.pdf | The fetched page is a promotional excerpt; level names and metrics were not visible. Relation to this talk: **unknown**. |

Earlier notes already cover Workstreams as a product: [TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md](TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md). This note does not repeat that.

## What it means for Warden (observations and candidate measurements, not decisions)

1. **Autonomy is capped, not self-granted, in both designs.** Factory caps agent autonomy by organization policy; Warden's effective authority is the intersection of platform constraints, operator ceiling and standing orders, and "a model recommendation never grants permission" (PRD §3; ADR 0008). Observation: the documented Factory mechanism is a ceiling set by people; the talk's "earned" mechanism is unknown.
2. **"Relax checkpoints as work proves reliable" has a Warden counterpart in the pilot activation gate and measurement (PRD §11; ADR 0018, measured not estimated; ADR 0022, new model starts paused).** Candidate measurement: per task class, the run-over-run rate of maintainer overrides, reverts and escapes after merge, kept as the only input to any proposal to widen authority. Whether the talk proposes a threshold: unknown.
3. **Independent validation is the shared control.** Missions separates implementer from validator and writes the contract before code. Warden freezes maintainer-approved acceptance tests (ADR 0014), measures test quality (ADR 0016), prefers pre-existing tests and differential checks (ADR 0017), and uses a separate review panel (ADR 0021). Candidate measurement: share of merged PRs whose acceptance evidence existed before the implementing session started.
4. **Fix-feature share as a quality signal.** The Missions example shows 34.4% of implementation features were fixes found by validation. Candidate measurement for Warden: per factory PR, the number of Rework rounds and review findings that were blocking, compared run over run. One vendor example is not a baseline.
5. **Signals in, accountable actions out.** The chapter on choosing a signal suggests work is started by an external signal. Warden's equivalent is Intake and Triage on submitted issues only, never invented work (PRD §5). Observation: do not add signal-driven work creation on the strength of this talk; its content is unknown.

Not drawn from this note: shared-memory folders and fan-out of many agents. Factory's own docs say shared notes and parallel agents are central to Workstreams; Warden's design is serial with fresh sessions and a ledger as the source of truth (PRD §3 [R] rule on Warden's own earlier prose being untrusted context). That contrast is recorded in the Cefalu note.

## Unverified

- Everything the speaker said (no transcript, no slides).
- Whether the talk gives numbers, thresholds or a definition of "signal".
- Speaker's exact role (one search-result description only).
- Upload date and length are from page metadata, not the video player.
- The relation of the maturity-model white paper to the talk.
