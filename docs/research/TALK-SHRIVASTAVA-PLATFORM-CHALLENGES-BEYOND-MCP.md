# Talk Research: "Scaling Enterprise AI: Platform Challenges Beyond MCP" — Utkarsh Shrivastava, Netflix

**Source:** AI Engineer Code Summit 2026, San Francisco, Tuesday 10 November 2026, 3:00 to 3:25 pm (https://aiewf.app/sessions/s0021, listed there as "Building a Shared AI Assistant: The Platform Challenges Beyond MCP"). Posted to the AI Engineer YouTube channel on 2026-11-30, 27:30 long.
- Video: https://www.youtube.com/watch?v=CPFzXqnxIfk
- Transcript: [sources/shrivastava-platform-challenges-beyond-mcp-transcript.md](sources/shrivastava-platform-challenges-beyond-mcp-transcript.md). No caption times could be read, so this note cites its segment labels **[S1]** to **[S14]**, which follow the chapter list in the video description.
- Companion: the speaker's interview with Daily Context, 12 November 2026 (https://dev.to/dailycontext/what-it-actually-takes-to-roll-out-ai-across-netflix-18h8). It covers the marketplace and ownership points in prose and gives no evaluation detail and no counts.

**Speaker:** Utkarsh Shrivastava, Senior Engineering Manager at Netflix, who leads engineering for enterprise AI (enterprise search, internal assistants and the platforms behind them): conference listing and speaker profile (https://sessionize.com/utkarsh-shrivastava).
**Researched:** 2026-12-01.
**Confidence:** HIGH for what the talk claims (the transcript was read in full; it is a single caption copy). MEDIUM for how far the lessons carry to Warden: the talk is about an internal question-answering assistant for company staff, reports no measurements of its own, and says so ("no standard framework exists yet" [S4]).

> **Status: PROPOSED.** The one change the talk justifies is in [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md) and the **[M]** passages of the PRD, for owner review. The MCP evaluation shortlist this note feeds is a separate document, [MCP-CANDIDATES-FOR-WARDEN.md](MCP-CANDIDATES-FOR-WARDEN.md). Nothing in either is adopted.

---

## Why this talk matters to Warden now

The owner asked which MCP servers might help Warden's tasks. The talk is the nearest thing to a field report on what happens after the answer is "many". Its thesis: MCP "did solve the connection but did not solve the disagreement" [S4]. Every extra connector "is another way for the agent to choose wrong" [S2], two connectors can each be right and still give different answers, and nobody may own the question [S3, S4]. The part of the talk worth carrying over is process, not the enterprise setting: gate each connector on an eval that runs on every change and every model [S6], fail the check when a new connector takes questions that belong to an existing one [S9], and plan for retiring a connector as well as adding one [S10].

Held against Warden's code on `main`, three facts shape how much of this applies:

1. **Warden has no MCP path today, so there is no collision to fix yet.** `packages/warden/src` contains no reference to MCP. The OpenCode config the adapter writes names one model provider and denies the others, with no MCP entry (`runner/opencode.ts:141-149`). A session's tool surface is a list of names over a deny-all start (`runner/agent-runner.ts:6`): Retro gets none (`retro/slice.ts:63`); Triage gets `read`, `glob` and `grep` over a snapshot when one is supplied and none otherwise (`triage/slice.ts:83`); Review gets the same three tools when a repository snapshot exists and `read` alone otherwise (`review/slice.ts:38,127`). There is no `list` tool: `read` lists a directory (as of 2026-12-04; the first reading of this note said `read` and `list`). The talk's cost, a pile of overlapping connectors, is one Warden avoids by construction; the talk's cure (evals in CI) is what protects that property when someone adds a server.
2. **The configuration a qualification covers does not mention the tool surface.** PRD §9 [H] lists model identity, harness name and major version, behavior-changing settings and any adapter digest (`prd/0001-warden-of-the-gate.md:435`). A verdict's provenance records tier, endpoint, model and harness (`runner/provenance.ts:10`). Neither records which tools or MCP servers the session could call. PRD §5 Review already says to "retain tool/model/check context needed to interpret evidence" (PRD line 152), and repository-enabled Triage now runs with the snapshot tools [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) proposal 3 describes (`triage/slice.ts:83`), so the tool surface already changes between runs. This is the gap the talk's "run the regression suite on every connector commit and every model" [S6] points at, and the only decision change this note proposes.
3. **Most Warden tasks have no model to serve.** PRD §5 makes Intake, Claim and Sweep deterministic Actions. Only Triage, Implement, Review, Rework and Retro run a model. So "an MCP for sweep" has no meaning; the candidates serve the four model tasks, and a deterministic task that wants GitHub data uses the runner's own API client under the credential controller (ADR 0011), not a model-facing server.

A same-day, same-venue talk makes the same warning from the other side: Fraser (Fivetran) says connecting an agent to every system of record through MCP "does not work well" for analytics, and that MCP tools remain useful "for taking action or for retrieving individual records" ([Fraser note](TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md), segment S4). Two first-party accounts with no measurements, from different companies, in the same direction.

---

## What the speaker claimed

1. Netflix rolled an internal agentic suite out to "more than 10,000 employees"; each domain team had previously run its own code-review bots and incident agents [S1]. **Self-reported; the interview gives no count.**
2. The AI tool is "the tip of the iceberg"; below it sit the agent harness (swappable), enterprise skills and MCPs, and human in the loop, and the skills and MCPs are where the time should go [S2].
3. Turning a data source on through MCP is a toggle, which raises velocity and ambiguity: "every connector and every tool that you add is another way for the agent to choose wrong" [S2].
4. Worked example: the suite answered "how many watched Rousey versus Carano" with 12.4 million from the analytics connector, then nearly 17 million from a transactional connector added later. Both are right: an average across the card versus the peak of the fight [S3]. **The two figures and what they measure are verified (below); that the internal tool returned them is not checkable.**
5. Three collisions: the same word with different meanings; overlapping scope (both tools can answer); and nobody owns the entity [S4]. Third-party reporting tools that now ship MCPs add to the confusion [S4].
6. Step one is RBAC at the platform layer, as a stopgap and "not a north star" [S5, S14].
7. Build an evaluation suite from day one; without one, debugging is reactive and "exponentially harder" after about three months [S6].
8. Run the whole regression suite on every commit that adds a skill, plugin or connector, and also when a user switches model, because a suite that passes on one model "might give a very different answer with a different model"; start with 20 to 50 cases drawn from failures you already see [S6].
9. Judge one, owners: a failed eval emails the team that owns the data, which is how two teams first learn they both claim a tool [S7].
10. Judge two, evidence: do not pick a connector by recency or tenure; when answers differ, label both. "This is a fallback, not a rule" [S7].
11. Judge three, intuition: who is asking changes the right answer (an on-call engineer wants peak, a business user wants audience). An interactive agent can ask; a long-running agent "should just pick one, state its assumption and continue" [S7].
12. Owners and evidence run before shipping; intuition is live. Domain teams own their regression tests; the platform owns the harness and a thin layer of cross-domain cases [S7].
13. Actions are read, reversible write or irreversible, and the stakes rise in that order. Reads err cheaply; reversible writes need observability and rollback; irreversible ones (an email to the company, an earnings deck) need the most care [S8].
14. Measures that the judges work: fewer hard conflicts (a new connector that takes an existing connector's questions fails the check), routing accuracy on the benchmark rerun on every change, fewer fallbacks and retries, conflicts handled as tickets rather than escalations [S9].
15. Open: who owns the authoritative entity; what users meant; how to retire a connector ("we have not reached a point where we are doing a good job"); when sharing is worth its coordination cost [S10].
16. Next week: write 20 eval cases, add overlap checks to CI, decide how the platform handles overlaps [S11].
17. Q&A: routing order was reversed from analytics-first to transactional-first because the transactional system "has answers to everything" while analytics holds only what the business rolls up [S12]. One default MCP was built over the existing API layer so each team did not write its own; "you very quickly need to go back to evals" [S13]. RBAC was placed at the platform where the query originates, then relaxed as teams needed more [S14].

---

## Verification against primary sources

| Claim | Source checked | Result |
|---|---|---|
| Speaker, title, venue, slot | aiewf.app session s0021; Sessionize profile; YouTube page | **Verified.** Senior Engineering Manager, Netflix; AIE Code Summit, 10 Nov 2026, 3:00 to 3:25 pm. The conference title differs from the video title. Length 1,650 s and publish date 2026-11-30 from the YouTube page. |
| The fight "launched" on 19 May | Netflix press release, 19 May 2026 (https://about.netflix.com/en/news/netflix-viewership-peaks-with-nearly-17-million-global-viewers-for-mvp-mmas-rousey-vs-carano-averaging-12-4-million-viewers-across-the-triple-main-event) | **Misdated by the speaker.** The event was Saturday 16 May 2026 at Intuit Dome; 19 May is the date Netflix published the viewership. Not material to the argument. |
| 12.4 million and "nearly 17 million" | Same press release | **Verified as Netflix's public figures, with different definitions.** 12.4M is the estimated average minute audience (Live+1, global) across the triple main event, per VideoAmp, G&G Closed Circuit Events and Netflix; the peak of nearly 17M is for Rousey vs. Carano. So the two numbers really measure different things, which is the speaker's point. That an internal analytics connector returned the first and a transactional connector the second is the speaker's account; it cannot be checked from outside. |
| OLAP versus OLTP as the cause | The speaker's reading | **Plausible, not verified.** The press release's own wording (average minute audience versus peak) fits it, but a rating-partner estimate and a live-system count are different things from analytics rollups and transactional records. |
| "More than 10,000 employees", connector counts | The interview post | **Unverified.** The post gives no counts; it says adoption is company-wide and now the default way of working. |
| "No standard framework exists yet" for settling overlapping connectors | MCP specification, version 2026-07-28 (https://modelcontextprotocol.io/specification/2026-07-28): the tools page and the headings of the security-best-practices, authorization and transports pages | **Consistent, not exhaustively checked.** The pages read define tool annotations, consent and token rules; none defines cross-server overlap resolution. The spec was not read line by line. |
| Tool descriptions alone cannot resolve conflicts (the abstract, not the talk) | Not testable from the transcript | **Unverified.** Independent, partial support: Atlas's own registered evaluation found it called in only 86 of 225 sessions and paid a tool-definition overhead ([CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md), section 2). |
| A suite passing on one model can fail on another | Compare [HARNESS-ADAPTERS-AT-SCALE](HARNESS-ADAPTERS-AT-SCALE.md) and PRD §9 [H] | **Consistent with independent evidence** (same base model, different harness or setting, different score). The model name "Opus 5.5" in the captions was not checked. |
| 20 to 50 cases is a good start | None | **Anecdote.** Warden's replay baseline already uses 64 cases ([REPLAY-QUALIFICATION-2026-11-28](REPLAY-QUALIFICATION-2026-11-28.md)). |
| Quotes attributed to others | None made | n/a |

---

## Each lesson against Warden

| Lesson | Warden today | Verdict |
|---|---|---|
| Every connector is another way to choose wrong (3) | Sessions are tool-less or `read`, `glob` and `grep` only; a candidate server is an addition to the surface, and each is judged by replay ([MCP-CANDIDATES](MCP-CANDIDATES-FOR-WARDEN.md)) | Covered in structure; **proposal 1** keeps it covered when a server is added |
| Run the regression suite on every connector change and every model (8) | ADR 0018 runs replay on every model, harness, prompt or configuration change; ADR 0022 and PRD §9 [H] list what a qualification covers: model, harness major, behavior settings, adapter digest. **No mention of tools or MCP servers.** | **Gap: proposal 1** |
| Overlap check: a new connector must not take an existing one's questions (9, 16) | Replay compares configurations on the cases both scored (ADR 0018). It does not single out cases the baseline already got right and ask that they stay right when a source is added | **Proposal 2** |
| Retire connectors, "teardown" (15) | Nothing says how a tool leaves the surface | **Proposal 2** (removal test) |
| One owner per question (4, 15) | One ledger and one writer for state (ADR 0012), compiler-backed lookup for code facts (ADR 0013), the decision corpus for rulings (PRD §8). The facts-to-owner mapping is spread across those documents | **Proposal 3**: write the table once |
| Evidence decides facts; label both rather than crown one (10) | ADR 0013 labels `precise`, `inferred`, `text`; missing context is never "no references" and never helps authorize a merge; abstention and `needs-info` exist | Covered; the "label both" fallback is the same idea as ADR 0013's tiers |
| Read, reversible, irreversible actions (13) | Tiered autonomy (ADR 0008); models only propose and the writer applies effects after validation (ADR 0012); sessions hold read-only access | Covered. What is missing is the rule that **a server's own read-only label is not trusted** (proposal 1) |
| RBAC at the platform layer (6, 17) | Credential controller with an operator ceiling, short-lived repo-scoped tokens, no write credentials in sessions (ADR 0011) | Covered by a stronger mechanism |
| Evals owned by domain teams plus a thin platform layer (12) | One maintainer owns the replay set; there are no domain teams | Does not apply |
| Intuition: who is asking (11) | Warden's askers are maintainers and contributors with fixed roles (PRD §3); Triage and Review answers do not depend on audience | Does not apply |
| Long-running agent "picks one, states its assumption, continues" (11) | A session that cannot decide abstains, asks (`needs-info`) or escalates; uncertainty escalates (ADR 0008) | **Do not take** for any verdict that can lead to a merge |

---

## Proposals (ADR 0030)

1. **The tool surface is part of the configuration.** For every session Warden records the allowed tool names and, for each MCP server, its name, exact version or content digest, and a digest of the tool list it reported after Warden's own allowlist. A change to any of them is a new configuration under ADR 0022. Warden decides which tools are read-only from its own table, never from the server's annotations (the MCP specification says clients must treat tool annotations as untrusted unless they come from trusted servers); only read tools can reach a session, and a tool list that differs from the recorded one fails preflight.
2. **An MCP server joins by replay, and leaves by replay.** Added: a full replay with and without it, compared on the cases both scored, plus an overlap check (a case the baseline got right must not flip, and any flip is listed by name). Removed: the same replay without it; if the numbers do not move beyond the interval, it goes. Tool-definition overhead counts in the cost figures (the Atlas evaluation shows it can dominate).
3. **One authoritative source per fact class, written once.** A short table in the docs names the owner of each class of fact (symbol definitions and references, item state, review state, maintainer rulings, repository files). A candidate server may answer a question the owner already answers only as a labeled second source; where they disagree, both are shown, nothing is picked by recency, and the disagreement is a replay finding.

Each is judged the way ADR 0018 and PRD §11 already require: a full replay before and after, on the cases both configurations scored. Proposal 1 changes no behavior today (the surface is already empty or `read`, `glob` and `grep`). It matters now that ADR 0028's snapshot tools exist, and again if any MCP server arrives.

## Left out, with reasons

- **An enterprise rollout playbook** (marketplace, certification, domain-team ownership). Warden serves one repository per instance; the owner is the single domain.
- **RBAC-first.** Warden's equivalent is the credential controller's ceiling and the read-only session, both already in ADR 0011 and PRD §9.
- **The "intuition" judge and asking the user "what did you mean".** Sessions are non-interactive and audience-independent.
- **Continue-on-assumption for long-running agents.** Conflicts with abstention and escalation on uncertainty (ADR 0008).
- **Routing order as a tuning knob** (transactional first). Warden does not route between overlapping sources; ADR 0013 fixes one baseline and labels the rest.
- **Any figure from the talk as a target.** There are none; "20 to 50 cases" is an anecdote.

## What the talk does not give Warden

- No measurements: no conflict counts, routing accuracy, eval-suite size or before/after numbers. Every claim is a lesson from experience.
- Nothing on code review, issue triage or any task where the output is judged by people who did not ask for it. The cost of a wrong answer to an analyst is a wrong number; Warden's is a bad merge or a closed issue that should be open.
- Nothing on credentials for a service that other people can write to; the credential model (ADR 0011) and the session sandbox (ADR 0004) are stricter than anything described.
- No security analysis of MCP servers themselves (local-server compromise, SSRF, token passthrough are named in the MCP specification's security best practices, and are covered in the shortlist note).

## What could not be checked

- Caption times (the copy had none) and any slide content.
- Whether the internal connectors returned the quoted figures, and the 10,000-employee figure.
- The model name spoken at [S6], and three phrases the captions garble (marked in the transcript).
- Whether the MCP specification contains a conflict-resolution mechanism outside the pages read.
