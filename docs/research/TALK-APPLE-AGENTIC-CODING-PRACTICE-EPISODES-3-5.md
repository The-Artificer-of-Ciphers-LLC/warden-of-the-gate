# Apple, Agentic coding practice Episodes 3 to 5: plans and validations, performance, beyond the task (Apple Developer)

**Domain:** the last three episodes of Apple's series on agentic coding: how to frame and check a task (3), measuring performance with agents (4), and scaling to long-running and parallel work with skills and evaluation (5).
**Researched:** 2026-12-21, against `main` at `247e5f6`, at the owner's request ("research and update pre and ADRs based on apples recommendation").
**Sources:** the transcripts of the three videos on the Apple Developer YouTube channel, as returned by Exa's page reader on the watch URLs (`CBJLZCvo0RY`, `KZ6b1DuuhAo`, `PtyXJMDYf9s`): Episode 3 "Plans and Validations" (published 2026-12-11, 37:39), Episode 4 "Performance is the feature" (19:54), Episode 5 "Beyond the task" (published 2026-12-16, 25:01). Earlier episode: [Episode 1](TALK-LAWRENCE-APPLE-AGENTIC-CODING-PRACTICE-EPISODE-1.md).
**Confidence:** HIGH that the talks say what is recorded here. Every point is the **speakers' opinion or account**: they are conversations with no measurements, and the Xcode 27.3 and `xctrace` features they describe were not checked against Apple's documents for this note. LOW as evidence about Warden's models.

> **What could not be seen.** Auto-generated transcripts only; no slides or screen. Speakers as the transcripts give them: host Angelica (technology evangelism), Nathan Lawrence (Xcode agentic experience) in Episodes 3 and 5, Harjas Monga (Instruments) in Episode 4.

## Recommendations, and what Warden takes

| # | Recommendation (speaker's words where quoted) | Ep. | Warden |
|---|---|---|---|
| 1 | Agents are "task completion machines"; shape a completable task. State what, what it is not, why, and how you will know it is done and correct. | 3 | Already the shape of a design card and frozen tests (ADR 0014). [ADR 0042](../adr/0042-tasks-are-framed-to-be-checkably-done.md) makes the four parts required on every task, with a done condition that is a check. |
| 2 | "Immortalize" context: a sparse `AGENTS.md` (a few sentences on why the app exists) and a docs folder kept as a living, culled archive of decisions. | 3 | The factory's OKF bundle is that archive (ADR 0038); a short generated brief points sessions at it. |
| 3 | Let the agent ask the person questions, multiple choice where possible, to fill context the code lacks. | 3 | Triage and the interview front end ask; ADR 0042. |
| 4 | Catch problems before they reach the person: fast per-file diagnostics, selected tests, previews and playground snippets; unit tests as "a catalog of expectations"; types (type states) and structured concurrency so wrong code does not compile. | 3 | Fits the executor loop (ADR 0016). Compiler-enforced guardrails are proposed as Atlas governed rules. |
| 5 | Keep a change the size of a reviewable human change; review it against its plan; split larger work into patches. | 3 | ADR 0042. |
| 6 | If you are arguing with an agent, end the session, write notes, prune them, start again. | 3 | Rework starts a fresh session from written findings; ADR 0042. |
| 7 | Separate investigate, plan and fix sessions give supervision points. | 3 | Triage, design card and build already do this. |
| 8 | "Profile early and profile often"; measure, on device, because nobody can judge an agent's code's performance by reading it. | 4 | [ADR 0043](../adr/0043-performance-is-measured-tools-report-people-decide.md); consistent with ADR 0018. |
| 9 | Apple's specialist skills give the agent the tools and the method but not the intent: whether to fix, offer options or file a bug comes from the developer. | 4 | ADR 0043; matches dreaming (ADR 0039) and the judge (ADR 0041). |
| 10 | Tool output in two forms: readable for people, and plain and token-efficient for agents. | 4 | ADR 0043. |
| 11 | Prove a workflow works before scaling it; many-persona systems often do no better than one agent. Evaluate with a mindset, not a research project: start from one real failure, add cases, keep old ones, and keep testing whether it beats doing without it, again as models improve. | 5 | [ADR 0044](../adr/0044-every-part-must-beat-its-absence-on-replay.md); builds on replay (ADR 0037) and skills judged by replay (ADR 0035). |
| 12 | Skills are a place for "fuzzy process", not documentation; knowledge belongs in types and docs. | 5 | ADR 0044. |
| 13 | Long-running dispatched work needs goals you can verify, or you cannot know when to look. | 5 | ADR 0042. |
| 14 | Xcode's MCP server can run in the background without the Xcode window, for example on a Mac mini running many tasks. | 5 | Apple projects build on a Mac runner ([ADR 0040](../adr/0040-solo-on-local-hardware-and-enterprise-on-azure.md)). |

Not taken as success measures: Episode 4's performance figures describe the app being built, not Warden; the owner's rule is that Warden's success is never measured by time.
