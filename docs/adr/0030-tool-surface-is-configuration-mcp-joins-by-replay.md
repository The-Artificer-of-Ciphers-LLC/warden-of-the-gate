# The tool surface is part of the configuration, and an MCP server joins only by replay

- **Status:** Draft (2026-12-01). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-01
- **Research:** [Shrivastava, "Platform Challenges Beyond MCP"](../research/TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md) (Netflix, AI Engineer Code Summit 2026), and the [MCP evaluation shortlist](../research/MCP-CANDIDATES-FOR-WARDEN.md) it prompted
- **Builds on:** [ADR 0004](0004-local-first-open-harness-runtime.md) (isolation), [ADR 0006](0006-agentrunner-adapter-seam.md) (the adapter validates effective tool permissions), [ADR 0011](0011-credential-controller.md) (no write credentials in sessions), [ADR 0013](0013-code-lookup.md) (Warden runs the lookup, not the model), [ADR 0018](0018-measured-not-estimated.md) (measured, not estimated), [ADR 0022](0022-new-model-starts-paused.md) (a qualification covers one configuration), [ADR 0028](0028-output-rules-written-once-and-checked.md) (Triage gets a read-only snapshot)

**Scope note (2026-12-07):** [ADR 0034](0034-every-ai-function-gets-the-tools-it-needs.md) is the owner's rule that every AI-facing function gets the tools, MCP servers and skills it needs. This ADR is the route by which one joins (recorded surface, replay on the available local model); it is not a reason to withhold one. "Review and Triage receive only read tools" below means their tools may not change anything, not that they are limited to few.

## Context

The tool inventory in this section describes the earlier research snapshot, not
the current OpenCode 2.4.3 catalog. Review and repository-enabled Triage use
`read`, `glob` and `grep`; `read` lists directories, and there is no `list` tool.
Implement and Rework also have controlled file-writing tools. This proposal has
not been implemented and does not change those task-specific permissions. See
[the harness evaluation](../research/AGENT-HARNESS-EVALUATION.md).

The owner asked which MCP servers might help Warden's tasks. The shortlist note ranks six candidates to evaluate, rejects or holds the rest, and adopts none. Two things in it need a decision rather than a measurement.

**The configuration a qualification covers does not include the tool surface.** PRD §9 [H] (ADR 0022's amendment) lists the model identity, harness major version, behavior settings and adapter digest. A verdict's provenance records tier, endpoint, model and harness, but not a complete session tool or MCP inventory. Review and Triage can use read-only repository tools; Implement and Rework also have contained file-writing tools. No MCP candidate is adopted. Shrivastava's proposed regression and overlap checks for connector changes are not implemented.

**Nothing says how a tool leaves, or how a server's own claims are treated.** The MCP specification says clients "MUST consider tool annotations to be untrusted unless they come from trusted servers" (tools page, version 2026-07-28). A server's `readOnlyHint` is a claim like any other model-adjacent claim in Warden. And Shrivastava's own open question, "how do we retire a connector", applies to any surface that only ever grows.

## Decision (proposed)

### 1. The tool surface is part of the configuration

- Every session records its tool surface with its provenance: the allowed tool names and, for each MCP server, the server name, its exact version or content digest, and a digest of the tool list it reported after Warden's own allowlist.
- A change to any of them is a new configuration under ADR 0022: its verdicts do not count toward auto-merge until it qualifies on replay, and comparisons run within one configuration (PRD §9 [H]).
- Warden decides which tools are read-only, by exact name, from its own table. A server's annotations are never the decision. Review and Triage receive only read tools; Implement and Rework retain their existing contained file-writing permissions. GitHub effects remain proposals the writer applies after validation (ADR 0012), not session-held write credentials (ADR 0011).
- Preflight fails closed if the live session lists a server or tool that is not on the recorded surface, or a tool list whose digest differs. Warden writes every server entry into the harness config itself; maintainer and repository MCP configuration never loads (ADR 0004).

### 2. A server joins by replay and leaves by replay

- **Joining.** A full replay with and without the server, compared on the cases both configurations scored, with the dev and holdout split once it exists (ADR 0018, ADR 0028). Beyond the task metrics, the report lists every case the baseline got right that the candidate changed (the overlap check), the share of sessions that called a tool and the share of calls that changed the answer, prompt cost including tool definitions, denied calls per 1,000, and wrong-revision citations (target zero).
- **First try is Mode A.** The runner starts the server and puts its cited answers in the packet, as ADR 0013 does for the compiler lookup, before any session calls a tool of its own. Mode B (the session calls tools) is tried only for a read-only set named by exact tool name, and only after Mode A showed the server's answers help.
- **Shape arm (2026-12-08).** The same route covers the shape of a tool, not only a server: for Implement and Rework, a shell tool with named allowed commands against the dedicated file tools (ADR 0006 records that the permission set has a `shell` action with a resource pattern), compared on the cases both pass, reporting turns, tool calls and tokens per resolved task beside agreement (PRD §11 [H]). Basis: [Schmid](../research/TALK-SCHMID-DELETED-90-PERCENT-OF-MY-HARNESS.md) reports equal scores and about half the cost with a Bash-only harness on his own tasks and frontier models (his claim, data not public); his Flash-class demo showed no gain, so the result for the local model is unknown until replay. A shell tool cannot be classified by exact tool name the way `read`, `glob` and `grep` are, so it is a candidate for Implement and Rework (already contained by the OS boundary) and joins Triage or Review only with its commands named and the sandbox still containing it. Nothing is adopted or scheduled by this bullet.
- **Skills, and loaded or not (2026-12-08).** The route covers a skill the same way. The replay record per case names the tools called and the skills loaded, so a change is attributed only to a capability the session used. [Kephart](../research/TALK-KEPHART-BUILD-YOUR-OWN-AGENT-HARNESS-EVE.md) describes Vercel's eve evals asserting exactly this (the assertions are verified in the eve docs). His claim that adding tools or an over-eager skill description degrades older workflows is an anecdote without data; it is a reason to compare changed cases, which this route already does.
- **Leaving.** The same replay without the server; if the numbers do not move beyond the interval, it is removed from the surface and its configuration is retired.

### 3. One authoritative source per class of fact, written once

A table in the docs (not in code, and not a second copy of the rules ADR 0028 puts in code) names the owner of each class of fact: symbol definitions and references (the compiler-backed lookup, ADR 0013), item and review state (the ledger, ADR 0012), maintainer rulings (the decision corpus), repository file contents (the read-only snapshot). A candidate server may answer a question an owner already answers only as a labeled second source. Where they disagree, both are shown and nothing is chosen by recency; the disagreement is a replay finding. Missing or contradicted precise evidence never helps authorize a merge (ADR 0013).

### How each is judged

Proposals 1 and 3 change recorded fields and a document, not behavior; they are judged by a test that fails when a session starts with a surface that is not recorded, and by review of the table. Proposal 2 is the judging method itself and is exercised the first time a candidate is armed. None is a measurement of model quality; the candidates' effect is measured as ADR 0018 requires.

### What this does not change

- No MCP server is adopted, enabled or scheduled. The shortlist is for evaluation only.
- Sessions stay fresh; applicable measured or operator-configured budgets remain explicit. Warden stays the only GitHub writer and credentials stay out of sessions (ADRs 0004, 0006, 0011, 0012).
- The approved lookup protocol ([CODE-INTELLIGENCE-OPTIONS](../research/CODE-INTELLIGENCE-OPTIONS.md) section 5) and its thresholds are unchanged; the shortlist adds arms to it.
- No enterprise access-control scheme, no per-audience answers and no "continue on a stated assumption" rule is taken from the talk; uncertainty still abstains or escalates (ADR 0008).

## Consequences

- A tool added in one place, whether an MCP server or ADR 0028's snapshot tools, cannot silently change what a qualification means.
- Provenance and the session record grow by a short surface descriptor; the digest is cheap to compute at preflight.
- Every candidate costs a replay run before it can matter, which is the point: the talk's cost of connecting is low and its cost of reactive debugging high.
- Whether OpenCode 2.x runs a configured local MCP server inside the contained process was a capability-spike item (ADR 0006). **Spike run 2026-12-07** ([survey](../research/TALKS-SKILLS-AND-MCP-SURVEY-2026-12-07.md), section 3.1, M1 to M12), on OpenCode 2.4.1 with CodeGraph 1.6.2: it runs, with conditions. The server connected inside Seatbelt only when started through its bundled `node` with the version directory as a read-only path. OpenCode offers an MCP tool only inside its code-mode `execute` tool, and the permission action is `<server>_<tool>`. CodeGraph cannot open a read-only workspace, so the index was copied to the per-run scratch directory; its file watcher cannot run there, so the index is frozen at the snapshot. Not tested: whether `websearch` and `webfetch`, which the model listed in one deny-all run, can be called (M12). The adapter writes no `mcp` entry today, so no replay arm exists (section 3.3 lists what one needs).
- Recording the existing surface would initially add provenance, not grant new tools.
- *Evidence (2026-12-09, [unhobbling note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md)).* Anthropic's harness guidance prefers a few general tools (a shell, SQL) over many narrow, overlapping ones, and keeps narrow tools that enforce a boundary. Its evidence is frontier Claude; one open-weight data point (a 17.4B-active model gaining on Terminal-Bench with a four-tool harness) is a vendor write-up. On the pool model, a general-tool arm is a replay candidate under section 2, never a default, and Warden's named, exact-name tools are boundary tools in the post's own sense. A report-a-problem tool joins by the same route ([ADR 0036](0036-sessions-see-their-limits-and-can-report-a-broken-environment.md)).

## Implementation note (WP-10, step 1 only)

`packages/warden/src/runner/tool-surface.ts` records the descriptor (sorted tool names, servers, digest) in review and Triage provenance (`surface`) and in the configuration key (`toolSurface`). `runValidated` refuses before any session when a runner's preflight reports a live tool or server that is not on the request's surface. The OpenCode runner does not yet report a live surface (whether it can is unverified), so that check is exercised with fakes only. Implement, Rework and Retro sessions are covered by the preflight check but write no provenance record. The replay manifest key carries no surface yet. No MCP is adopted.

## Evidence added 2026-12-11

[Pinner (Exa), "What Your AI Doesn't Know"](../research/VIDEO-4P4T9fvAsmA-AGENT-SEARCH-KNOWLEDGE-LAYER-2026-12-11.md) argues that a model's knowledge is out of date and that a search tool helps. It is a vendor talk on the vendor's own benchmark, so it shows no effect for Warden's tasks. If a search or documentation tool is ever proposed, it joins by this route (recorded surface, replay with and without). Its egress would be a separate boundary decision for the owner (ADR 0004; the shortlist rejected hosted Context7 for that reason). Proposal only; nothing here is decided.

## Evidence added 2026-12-30

OpenCode's current documentation says that a server's tools go through code mode by default, and that `codemode: false` on a server lists them directly ([OpenCode, MCP servers](https://opencode.ai/v2/docs/mcp-servers/)). The spike above saw only the default, on 2.4.1. So an MCP arm has two shapes, direct and code mode, and they are replayed apart; which OpenCode version first accepts the setting was not checked. Guests on the podcast "AI That Works" who build code-mode products advise it for many tools and chained calls, and say the gain is small for about five ([research note](../research/PODCAST-AI-THAT-WORKS-2026-12-30.md)). Triage and Review have three tools, so nothing changes for them.

## Owner decision

Pending. The three proposals remain open for owner review.

## Related

- PRD §5 (task contracts), §7 (lookup), §9 [H] and its [M] companion, §11
- [Shrivastava note](../research/TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md) and [MCP shortlist](../research/MCP-CANDIDATES-FOR-WARDEN.md)
- [Fraser note](../research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md): the same-day talk that says MCP over source systems works poorly for analytics
