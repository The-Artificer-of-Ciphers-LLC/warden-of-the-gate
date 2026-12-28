# PRD: The Warden of the Gate

- **Status:** Draft - owner product review complete; implementation proofs pending
- **Date:** 2026-11-17 (research reconciliation 2026-11-24)
- **Owner:** @trek-e
- **Supporting decisions:** [ADR index](../../README.md); all ADRs remain editable working drafts.
- **Research:** [Platform best practices](../research/PRD-BEST-PRACTICES.md), [code-intelligence options](../research/CODE-INTELLIGENCE-OPTIONS.md), [correction ladder](../research/FRAMEWORK-CORRECTIONS.md), [pitfalls](../research/PITFALLS.md), [summary](../research/SUMMARY.md) and the `TALK-*` notes in [research](../research/).
- **Research reconciliation (2026-11-24):** text marked **[R]** was added by comparing the research directory with this PRD. It was **PROPOSED, awaiting owner review**, like other post-review additions, until @trek-e decided on 2026-12-09 that the alpha rule covers it: [R] text is a working requirement that work builds against, amended or dropped by the measurement that tests it, and any number in it goes by the 2026-11-29 limits ruling ([2026-12-09 decisions](#owner-decisions-from-the-research-reconciliation)). The §3 trusted-base and Actions-hardening bullets were confirmed on 2026-11-27. [Owner decisions](#owner-decisions-from-the-research-reconciliation) lists the research points that needed a ruling: those decided on 2026-11-24, and those still open.
- **Tests-over-review reconciliation (2026-11-25):** text marked **[T]** applies the method in [Review the tests, not the diff](../research/TESTS-OVER-CODE-REVIEW.md) (frozen acceptance tests, contract review as the human gate, a bounded verification loop and test-quality evidence), with proposed [ADR 0014](../adr/0014-frozen-acceptance-tests.md), [ADR 0015](../adr/0015-contract-review-human-gate.md) and [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md). The owner ruled on the questions it raised on 2026-11-25 (bug reproducers, boundary changes as proposed designs, review only on contributor PRs, surviving mutants fail the check, hidden acceptance checks as a pilot; the reviewer model is still undecided); the text below marks where. **Accepted by @trek-e on 2026-11-27** ("Accept, in that order"): ADRs 0014, 0015 and 0016 are accepted and built in the order 0014 (frozen tests), 0016 (verification loop), 0015 (contract review); see [Owner decisions](#owner-decisions-from-the-research-reconciliation).
- **Implementation planning:** [Proposed phased plan](0001-warden-of-the-gate.implementation-plan.md) and [coverage trace](0001-warden-of-the-gate.implementation-trace.json); these do not replace the product contract or authorize live operation.
- **Agent-written-code talk (2026-11-25):** text marked **[S]** comes from [Sumner](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md). It is **PROPOSED, awaiting owner review**, except what @trek-e decided on 2026-11-26: the older-test rule, where new feature tests go and opt-in differential checks in §7; no planning documents and cited rules that must resolve in §5 Implement; the special-casing check in §5 Review and its replay case in §11; the scorecard pause and how it lifts in §5 Retro; and, on 2026-11-27, the weighted scorecard and model scorecard in §5 Retro, the replay sets in §11 and how a redundant added test is shown in §7. See [ADR 0017](../adr/0017-preexisting-tests-and-differential-checks.md) and [ADR 0018](../adr/0018-measured-not-estimated.md). Its open questions are in [Owner decisions](#owner-decisions-from-the-research-reconciliation).
- **Pi creators talk (2026-11-26):** text marked **[P]** comes from [the Pi creators live stream](../research/TALK-PI-CREATORS-LIVE.md). @trek-e decided its open questions on 2026-11-28; each [P] passage below carries its ruling. See [ADR 0020](../adr/0020-review-attention-and-maintainer-understanding.md), [ADR 0021](../adr/0021-cross-family-review-panel.md) and [ADR 0022](../adr/0022-new-model-starts-paused.md), and the rulings in [Owner decisions](#owner-decisions-from-the-research-reconciliation).
- **Harness adapters article (2026-11-28):** text marked **[H]** comes from [Hugging Face, "Introducing harness adapters"](../research/HARNESS-ADAPTERS-AT-SCALE.md). It was **decided 2026-11-28 (@trek-e)**: "Merge" on PR 175, in answer to "Merging it is your yes to the four proposals." See [ADR 0027](../adr/0027-replay-cases-are-validated.md), the amendment at the end of [ADR 0022](../adr/0022-new-model-starts-paused.md) and the cost rule in [ADR 0018](../adr/0018-measured-not-estimated.md). Its questions are in [Owner decisions](#owner-decisions-from-the-research-reconciliation).
- **Ontologies-as-guardrails talk (2026-11-28):** text marked **[O]** comes from [Frank Coyle, "Ontologies as Guardrails for AI"](../research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md). It is a **proposed working draft; implemented and under test** (alpha rule, owner 2026-12-05: merging a PR is review, not ratification). See proposed [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) and its question in [Owner decisions](#owner-decisions-from-the-research-reconciliation).
- **Agent-guardrails follow-up (2026-11-30):** text marked **[C]** applies the [complete caption analysis of Coyle's AI Engineer upload](../research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS-AIE-VIDEO.md), checked against official hook documentation and W3C specifications. The amendments to ADRs 0028 and 0029 are **PROPOSED, awaiting owner review**: enforce tool preconditions before execution, validate returned data, and retain relationship provenance without treating graph inference as authority. No ontology runtime or new default limit is added.
- **Inference-provider reconciliation (2026-11-30):** keep mlx-serve for development/testing and plan an explicitly selected LiteLLM gateway through the same harness. An experimental loopback-broker path now supports replay only; direct gateway integration, endpoint qualification and live use remain unimplemented. See the [connection research](../research/LITELLM-INFERENCE-PROVIDER.md) and [replay reference](../replay-reference.md).
- **MCP talk (2026-12-01):** text marked **[M]** comes from [Shrivastava, "Platform Challenges Beyond MCP"](../research/TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md) (Netflix). It is **PROPOSED, awaiting owner review**. See proposed [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md), its question in [Owner decisions](#owner-decisions-from-the-research-reconciliation), and the [MCP evaluation shortlist](../research/MCP-CANDIDATES-FOR-WARDEN.md) (nothing adopted).
- **Code Summit talks (2026-12-04):** text marked **[F]**, **[J]** and **[D]** comes from [Friedman](../research/TALK-FRIEDMAN-SHOULD-THIS-MERGE.md), [Jain](../research/TALK-JAIN-FIGHTING-SLOP.md) and the "Would a codebase database help?" section of [Fraser](../research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md). It is **PROPOSED, awaiting owner review**. See the proposed amendment to [ADR 0015](../adr/0015-contract-review-human-gate.md), proposed [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) and the ladder added to [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md); their questions are in [Owner decisions](#owner-decisions-from-the-research-reconciliation). The Kumar and Cefalu/Horthy talks change no text.
- **Migration-ratchet talk (2026-12-07):** text marked **[G]** comes from [Poehnelt, "Agent Migrations with ast-grep"](../research/TALK-POEHNELT-FINISHING-AGENT-MIGRATIONS-AST-GREP.md) (transcript not obtained; his post and the tool documentation were checked, his benchmark is his own data). It is a **proposed working draft**; see [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md).
- **Agent-shapes talk (2026-12-05):** text marked **[Y]** comes from [Mahdid, "Agent Shapes"](../research/TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md). It is a **proposed working draft**; see [ADR 0018](../adr/0018-measured-not-estimated.md).
- **Unhobbling-harnesses post (2026-12-09):** text marked **[U]** comes from [Martin, "Unhobbling agent harnesses"](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md) (claude.dev, Anthropic, 2026-12-08), checked against Anthropic's docs and the research on small open models. Its numbers are Anthropic's own, on frontier Claude, so nothing is removed on its word: removals are replay arms. It is a **proposed working draft**; see proposed [ADR 0036](../adr/0036-sessions-see-their-limits-and-can-report-a-broken-environment.md), the amendments to ADRs 0005, 0006, 0014, 0016, 0019, 0028, 0033 and 0035, and its questions in [Owner decisions](#owner-decisions-from-the-research-reconciliation), including one conflict with recorded rulings. No limit is added.
- **Safe-software-factory talk (2026-12-10):** text marked **[V]** comes from [Finch, "Building a Safe Software Factory"](../research/TALK-FINCH-SAFE-SOFTWARE-FACTORY.md) (Sonar, a vendor talk with no data). Most of its four loops are already held here; it adds three shown or measured items and no gate, cap or limit: other open PRs that change the same files (§3, §5 Implement; [ADR 0015](../adr/0015-contract-review-human-gate.md) amendment), the merge branch's own checks after a Warden merge (§5 Sweep; [ADR 0018](../adr/0018-measured-not-estimated.md)), and a replay arm that states activated checks to Implement and Rework before they write ([ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) amendment). It is a **proposed working draft**; its questions are in [Owner decisions](#owner-decisions-from-the-research-reconciliation). Not taken: model-rated risk tiers, auto-approve, rollout control.
- **Agent-search talk (2026-12-11):** [Pinner, "What Your AI Doesn't Know"](../research/VIDEO-4P4T9fvAsmA-AGENT-SEARCH-KNOWLEDGE-LAYER-2026-12-11.md) (Exa, a vendor talk; its numbers are Exa's own and one conflicts with the event page). Evidence only: it bears on the network rule in §3 and on [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md), and changes no requirement.
- **Earned-autonomy talk (2026-12-12):** [Alvoeiro, "Earning Autonomy: From Missions to Workstreams"](../research/TALK-ALVOEIRO-EARNING-AUTONOMY-MISSIONS-TO-WORKSTREAMS.md) (Factory, a vendor talk; transcript not obtained, so only its description and Factory's own documentation were read). Evidence only: Factory's documented mechanism is a ceiling set by people, as in §3, and its documentation gives no rule that relaxes a checkpoint by track record. It changes no requirement and adds two candidate measurements to §11 ([ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md), [ADR 0018](../adr/0018-measured-not-estimated.md)).
- **Operator-attention talk (2026-12-12):** [Meijer, "Forget AGI. You're Surrounded by Low-Hanging Fruit"](../research/TALK-MEIJER-LOW-HANGING-FRUIT.md) (transcript not obtained; only the description and chapter titles were read, and the speaker gives no measurement). Evidence only: it changes no requirement and adds three candidate measurements to §11 ([ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md), [ADR 0020](../adr/0020-review-attention-and-maintainer-understanding.md), [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md)).
- **Research audit (2026-12-12):** every note under `docs/research/` was read against this PRD and the ADRs. Evidence only, with three kinds of change: text that a later measurement had made stale is corrected (§5 Triage, §9, §11 item 19); two 2026-11-29 rulings that no section stated are stated in §2; and ideas the notes hold that no requirement takes are listed in §12 with where each stands. No gate, limit or default changes. Measured results and candidate measurements went to ADRs 0007, 0013, 0018, 0026, 0027, 0028, 0030, 0032, 0033, 0034, 0035 and 0036.
- **Agent design patterns (2026-12-27):** text marked **[A]** comes from [Google's guide to agent design patterns, set against Warden](../research/AGENT-DESIGN-PATTERNS-GOOGLE.md), with the measured evidence behind each pattern. It is a **proposed working draft**; see proposed [ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md) and the amendments of the same date to ADRs 0016, 0021, 0036, 0041 and 0044. It confirms the pipeline's shape. No gate, cap or limit is added.
- **Real-time data for agents, a video (2026-12-28):** text marked **[B]** comes from [Fink (IBM), "How Does Medallion Architecture Deliver Real-Time Data to AI Agents?"](../research/VIDEO-AM5A4yig7UY-MEDALLION-REAL-TIME-DATA-2026-12-28.md), a vendor explainer without measurements, set against Warden together with measured evidence. It is a **proposed working draft**; see the amendments of the same date to ADRs 0008, 0012 and 0039. It confirms that decisions are bound to a revision and not to an age. No gate, limit or schedule is added.
- **Harness and debugging reconciliation:** [research and trace findings](../research/AGENT-HARNESS-EVALUATION.md) distinguish implemented input/feedback changes from proposed executor-grounded handoffs and dependency-aware agent decomposition. They do not establish blind recall improvement or model qualification.

## TL;DR

Warden is a self-maintaining software factory for GitHub repositories. It triages issues, reviews PRs, **fixes bugs and builds features and enhancements**, follows up with contributors, merges eligible changes, takes over abandoned work, and proposes improvements to its own rules under human oversight.

The MVP proves the whole loop on GSD Core, the **pilot repo**. One instance governs one repository. A maintainer manually starts bounded, once-through AI scans on a Mac using OpenCode and an explicitly approved inference endpoint: mlx-serve remains the development/test service, with a LiteLLM OpenAI-compatible gateway offered as an alternative connection. GitHub Actions performs deterministic housekeeping and serialized posting, never inference. Eligible auto-merge is a core capability, including contributor PRs. Warden does not write to contributor branches: on contributor PRs it is a review agent only (owner ruling 2026-11-25, §5 Review). Operational settings live in `.github/warden.yml`; declarative standing authority lives in `.github/ORDERS.yaml`.

## 1. Problem, users and outcomes

Busy repositories accumulate repeatedly reviewed but unfinished PRs, unanswered issues, abandoned claims, and undocumented maintainer decisions. A long-lived session loses focus, waits for humans or CI, and forgets prior work when it restarts. The pilot backlog motivating this design had approximately 72 open PRs; that is context, not a fixed acceptance baseline.

The primary user is a solo or small-team maintainer. Contributors need clear expectations, attributable feedback and fair ownership. Other maintainers must be able to adopt the same factory through configuration rather than repository-specific task code.

Required outcomes:

- Every adopted open item has one durable, visible workflow state and a clear next action or blocker.
- Completed reviews are reused for unchanged inputs; new code receives appropriate delta review.
- Confirmed bugs and approved features/enhancements progress through implementation, verification, review and eligible merge.
- Human intervention concentrates on product decisions, risk, authority changes, exceptions and genuine uncertainty.
- Missed commitments lead to predictable takeover without losing the underlying issue or useful contribution.
- Cold starts, outages, retries and stops preserve accepted decisions and recoverable work.
- Routine inference can use endpoints with no per-token charge; local hardware, energy and model-context costs still matter. Any per-token endpoint needs an explicit grant and spending caps; a gateway URL alone establishes neither price nor privacy.

## 2. MVP boundary

### Included

All eight tasks are required: **Intake, Triage, Claim, Implement, Review, Rework, Sweep, Retro**. The first release is narrow in deployment and throughput, not a review-only substitute for the factory.

- One repository per instance; instances may share a host and approved inference service but not authority or mutable item state.
- Maintainer-operated Mac, OpenCode adapter first, provider-neutral approved endpoints. Keep mlx-serve for development/testing; offer a LiteLLM gateway through its OpenAI Chat Completions connection. Support the API styles and conformance targets already decided in [MODEL-CONNECTIONS](../research/MODEL-CONNECTIONS.md); an endpoint is usable only for protocols it passes, not presumed to support every style. OpenAI compatibility does not imply use of OpenAI's cloud.
- Approved endpoints only, checking the actual resolved endpoint, provider and exact model, not merely a configured default. Select the connection explicitly; no silent model substitution or fallback between mlx-serve and the gateway. Keep cost classification separate from network location: "local" means no per-token charge under the 2026-11-29 owner ruling, not guaranteed on-Mac/private inference. Unknown pricing or routing remains unknown, not free/local by assumption. **Ruled 2026-11-29 ([MODEL-CONNECTIONS](../research/MODEL-CONNECTIONS.md)), stated here 2026-12-12:** every repository declares its data classification, with no default, and a run is refused when that classification is above the endpoint's ceiling (W-10, #72, not built); mlx-serve `@peer` and `@provider` models are refused unless a registry entry allows them, and are classified at the tier of the machine or service that serves them (W-11, #71, later).
- Manually triggered AI scans only: bounded queue snapshot, serial items, fresh sessions, report and exit. Do not wait inside a session for CI or a human.
- An initial configurable limit of one open factory implementation PR. Serial review/triage of other items remains possible.
- Deterministic Actions intake, claims, deadline/staleness handling, reconciliation and serialized posting can continue while the Mac is off.
- Optional lightweight Discord/credential control helper while the Mac is awake. Recording a decision does not start AI work.
- Versioned Mac CLI/npm distribution, quickstart and tested runtime/harness/model matrix. Harness, model service and execution isolation are explicit prerequisites.
- Code lookup, static-first verification, durable decision retrieval, and an evidence-based graph-integration evaluation.

### Deferred, not hidden MVP requirements

| Area | Later direction |
|---|---|
| AI pickup | GitHub webhooks/event-driven pickup and scheduled AI operation after MVP validation; no recurring local polling in MVP |
| Harnesses/models | Pi adapter; orchestrator/worker model split after measurement. Additional endpoint profiles follow the same approval, conformance and spending rules rather than requiring a new harness |
| Interactive surfaces | Bionic optional, not a required unattended engine; Teams/Slack after Discord. Discord approve/deny buttons and the Gateway helper that would receive their clicks come after the pilot; MVP cards are link-only (owner ruling 2026-11-27, §8) |
| Distribution | Warden Docker image and broader Linux deployment; Kubernetes/Helm after that. Containers may still provide MVP worker isolation. |
| Enterprise | Management REST API, enterprise RBAC, dashboards, organizational tenancy, cross-repository orchestration and aggregate oversight |
| Policy/storage | General executable DSL, general migration engine, mandatory graph database, model training on the decision corpus |
| Retro sampling | **[R]** Once auto-merge has live data, Retro may show the maintainer a small sample of auto-merged work to look at after the fact ([Dill](../research/TALK-DILL-ZOMBIE-UI.md) candidate 2). Owner ruling 2026-11-24: "hold for now". Not a requirement |

The executable may remain `warden`, but the npm package must use an organization-owned scope: unscoped `warden` is an unrelated package. Confirm scope ownership and availability before publishing.

## 3. Authority and trust boundaries

Effective authority is the intersection of mandatory platform constraints, the operator-approved authority ceiling, and approved repository standing orders. A model recommendation never grants permission. Policy changes proposed in a PR do not authorize that PR.

- GitHub App identity for repository effects; short-lived, operation/repository-scoped credentials. No root secrets or GitHub write tokens in agent sessions.
- Factory built-ins own orchestration. Issues, PR text, repository agent instructions and standing orders cannot introduce arbitrary executable task programs.
- Product agent/phase workflows are maintained as code, not executed as factory machinery. Trusted build, lint and test commands are allowed for verification.
- **Every AI-facing function gets the tools, MCP servers and skills it needs to solve the issue it is given** ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md); owner, 2026-12-07). No session is tool-less or patch-only by design: Triage and Review have `read`, `glob` and `grep` by default, with the lookup clone checkout when one is available. Tools are named allows inside the sandbox; an MCP server or skill joins by the ADR 0030 route (recorded surface, replay); no cap, limit or timeout unless measured or defined by the model. Review additionally gets prefetched inputs. Implement/Rework may change only an isolated factory workspace within approved scope.
- Running generated/contributor code, dependency installation scripts, build plugins, lint and tests requires a real OS/container boundary. A worktree alone is not isolation.
- Exclude home credentials, unrelated files and unrestricted network access. Any allowed network/resource access is explicit and bounded. Do not run fetched code or repository plugins in privileged bookkeeping.
- Missing isolation or unknown authorization blocks the affected action visibly. No unsafe fallback into the maintainer's login environment.
- Structured-output validation is necessary, not sufficient: the deterministic core independently checks identity, scope, current inputs, evidence, policy and requested effects.
- **[C]** Enforce required tool preconditions before execution, not only when the session submits its final result. An otherwise well-formed call outside the approved tool/resource scope must not execute; an unavailable or failing required guard blocks the operation visibly. Validate a tool's returned structure and applicable semantic constraints before accepting it as evidence or passing it as a successful result to downstream work. Post-call rejection cannot undo an effect: preserve and reconcile any uncertain external outcome rather than blindly retrying. Harness hooks may implement interception only where capability tests prove the required behavior; they do not replace OS containment or the serialized writer ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md)).
- **[R]** Issue and PR text, comments, reporter-asserted diagnoses, and Warden's own earlier prose (comments, cards, summaries) are untrusted context for later sessions: never instructions and never evidence. State and accepted findings come from the ledger's validated records, not from re-reading Warden's prose. Identify actors by numeric user/App ID, not login or display name.
- **[R]** Evaluate `.github/warden.yml`, `.github/ORDERS.yaml`, Warden workflows and any repository rule files Warden enforces from the trusted base revision only. A PR that changes them gets full review and a maintainer decision, never delta review. **Confirmed by @trek-e on 2026-11-27** (see [Owner decisions](#owner-decisions-from-the-research-reconciliation)); built in `config/trusted.ts` and the review slice.
- **[R]** Actions hardening: no workflow checks out or runs PR code with write credentials (no `pull_request_target` execution of contributor code); untrusted event text reaches scripts through environment variables, never inline expressions; third-party actions are pinned by full commit SHA; workflows pass a workflow linter such as actionlint or zizmor in CI. The App requests no `workflows` permission, and factory branches use a reserved prefix protected by a repository ruleset. **Confirmed by @trek-e on 2026-11-27** (see [Owner decisions](#owner-decisions-from-the-research-reconciliation)); checked by `config/workflow-check.ts`, zizmor in CI and the credential controller. The ruleset that protects the factory prefix is set on GitHub by the maintainer.
- **[R]** Validate every outgoing comment, review and card before posting: length cap, no secrets or credential-like strings, no @mentions or team pings except configured maintainers, no external images, labels only from the task's allowlist. A failed check blocks that effect visibly.

### Eligible auto-merge

Live auto-merge is the default for eligible contributor and factory PRs, including approved features/enhancements. It requires:

1. Approved scope or applicable standing authority; valid current approvals where required.
2. Current completed review and independently captured task-appropriate verification evidence.
3. No unresolved findings enabled as merge gates.
4. Required GitHub checks/reviews and repository rules satisfied; PR ready, not draft.
5. Current head and applicable policy match the accepted evidence; current base context has been checked for material invalidation; no applicable hold or stop.
6. Merge request bound to the reviewed head, followed by reconciliation of the actual outcome.

**[B] Proposed.** The base check of item 5 is done by code. It compares the base the review saw with the branch as it is now and gives one of four answers: not moved, moved with no shared file, moved with these shared files, or unknown. The answer is recorded and shown on the card. It blocks nothing until the maintainer rules on it from the counts in §11 ([ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md)).

Risk is separate from finding severity. Evaluate affected interfaces, sensitive paths, migrations, dependency effects and blast radius. Do not turn a clean diff, low severity, code-size percentage or model confidence score into authorization.

**[F]** A blast radius or reason that a model session wrote about its own change (the Implement session's `Merge Danger` line, Triage's proposal) is shown on the card and in the PR body as that session's claim, not as evidence. The card also shows the reach Warden derives itself: the changed paths grouped by the configured boundary classes and shared-component paths, and, once a graph lookup is adopted ([ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md)), the callers of changed symbols, each labelled with its revision and tier. Derived reach that is missing is shown as unavailable, never as none. Neither the claim nor the derived reach sets the door type or any gate ([ADR 0015](../adr/0015-contract-review-human-gate.md), proposed amendment 2026-12-04).

**[V] Proposed.** The derived reach also lists the other open PRs that change any file this PR changes, each by number with the shared paths, from GitHub's file list for each open PR; the card, the check run summary and the Review packet carry the same list. It is shown, never a gate, and a model never decides whether two PRs conflict. A list that could not be read is shown as unavailable, never as none; when a listed PR merges, gate 5's changed-base rule applies as today ([ADR 0015](../adr/0015-contract-review-human-gate.md), proposed amendment 2026-12-10; [Finch](../research/TALK-FINCH-SAFE-SOFTWARE-FACTORY.md)).

**[T]** Boundary changes floor at a maintainer decision even when every other gate passes ([ADR 0015](../adr/0015-contract-review-human-gate.md)). **Decided 2026-11-25 (@trek-e):** the maintainer gets a proposed design, not a diff to read. Warden produces it with an architecture-review tool such as Matt Pocock's `improve-codebase-architecture` skill, and its fidelity can be raised or lowered. For the MVP the maintainer's part is limited to simple decision-matrix questions, and Warden builds and deploys based on the answers. Default boundary classes, configurable: exported or public interfaces and API contracts; database schemas and migrations; authentication, authorization, secrets and security-sensitive paths; a new dependency or a major-version dependency change; shared components the repository names; test, verification and CI infrastructure; external effects such as publishing, releases and deploys (added 2026-11-26). Eligible non-boundary work does not need a human on the implementation diff; it rests on frozen tests, test-quality evidence and AI review as one layer. **Decided 2026-11-26 (@trek-e).** These are the default classes. A change is a one-way door (hard to reverse) exactly when it touches a boundary class, and every one-way door comes to the maintainer as a decision card. The door type is set by the configured classes, never by a model's judgment of how reversible a change is. Changes outside the classes are two-way doors and follow the ordinary gates.

High-risk or uncertain work and changes to workflows, standing orders, access/maintainer policy or Warden's own authority require a maintainer decision. Feature/enhancement scope and acceptance criteria require approval. `wontfix` decisions require maintainer authority. Blocker findings always stop merge; major, minor and nit findings also block by default, individually configurable.

Verified automation-origin dependency/CVE fixes automatically approve and merge when within authorized scope and all gates pass. Verify origin and actual change; a security label is not sufficient. Breaking majors, migrations and high-impact/uncertain updates escalate unless that specific class is already authorized. Urgency does not bypass gates.

An App cannot supply an independent approval of its own PR. A second local session is not a second GitHub identity. Preflight incompatible branch rules and explain the required legitimate approval path; never fabricate reviewer independence or bypass protections.

## 4. Durable state and transitions

### Canonical state and independent facets

One Warden-owned ledger comment per issue/PR is authoritative. Configurable labels are a searchable projection, not a second competing database. An authorized maintainer override must pass through the same validated state writer.

| Item | Canonical open workflow states | Terminal states |
|---|---|---|
| Issue | `needs-triage`, `needs-info`, `needs-decision`, `ready`, `claimed`, `implementing`, `in-review`, `blocked` | `resolved`, `closed` |
| PR | `needs-review`, `needs-author`, `needs-rework`, `needs-decision`, `waiting-checks`, `merge-ready`, `blocked` | `merged`, `closed` |

State names are semantic identifiers; displayed label names are configurable. Store blocker reason and intended resumption when blocked. Processing leases/attempts are separate from workflow state.

**[R]** Trust a ledger comment only when its author is the configured App's numeric ID; a look-alike comment from anyone else is ignored and reported. Encode the ledger payload so item text cannot terminate or forge its marker. GitHub caps a comment body at 65,536 characters, so the ledger compacts history (keeping current state, open obligations and references to archived records) before it nears the cap; it never silently truncates. A label edit by an authorized maintainer becomes an override request through the writer; any other drift is re-projected from the ledger with a short explanation.

Independent facets include work kind (bug, feature, enhancement, dependency, documentation and configured categories), finding severity, change risk, ownership, and low-effort indicators. A quick win is not a mutually exclusive kind or workflow state.

### Principal transitions

| Event | Required transition/effect |
|---|---|
| New/adopted issue | `needs-triage`; missing information routes to `needs-info` |
| **[R]** Reporter supplies requested information | `needs-info` returns to `needs-triage`; the reporter-information clock stops |
| Confirmed unclaimed bug within authority | `ready` |
| Feature/enhancement proposal | `needs-decision`; approved criteria/design allow `ready` |
| Contributor volunteers | Assign immediately, record commitment window, enter `claimed`; not factory-ready |
| Factory starts eligible work | Record factory ownership, enter `implementing` |
| Complete linked PR submitted | Issue `in-review`, PR `needs-review`; preserve actual submission timestamp |
| Review finds enabled blocking findings | Contributor PR `needs-author`; factory PR `needs-rework` |
| Review clean, CI pending | `waiting-checks`; do not repeat model review |
| All current gates pass | `merge-ready`, then reconcile merge outcome |
| Missed delivery | Release claim; close unfinished PR, retain issue and takeover context; return eligible issue to `ready` |
| Material scope/design change | `needs-decision`, not silent scope expansion |
| Actual merge and satisfied linked work | PR `merged`; resolve linked issue according to repository linkage and verified scope |

Closed PRs do not imply resolved issues. GitHub state changes made outside Warden must be reconciled, not overwritten blindly. Never reopen an intentionally closed item simply because a stale operation arrives.

### Minimum ledger and operation records

Record item/repository identity, schema/revision, workflow state/facets, ownership, linked work, pending obligations/deadlines, holds, accepted review inputs/findings, evidence references, approval references, rework count and applied operation IDs. Issues have no PR head SHA.

Review identity includes PR head, relevant base context, effective policy and material evidence context; retain tool/model/check context needed to interpret evidence. Only accepted completed Review results advance the review marker. Intake, Implement and Rework never do.

Material new evidence can invalidate affected findings or verification even when the head is unchanged. Record the evidence and invalidation reason; an acknowledgement, ordinary CI completion or repeated unchanged finding is not a new review input. Base advancement requires a compatibility check, not an automatic full review of every unrelated commit or an assumption that all base changes are irrelevant.

All Intake/Claim/Sweep and local-result effects share one serialized Actions posting path. The local runner submits validated intents; it does not race Actions to edit the same ledger.

- Persist operation intents independently of bounded Actions concurrency queues.
- Re-read current item, policy, approvals and stop controls before an effect.
- Use durable operation identities, resumable application and reconciliation of uncertain outcomes. Enqueue/HTTP acceptance is not completion.
- Recover from lost events, duplicate deliveries, interrupted writes and effect-applied/acknowledgement-lost cases without duplicate accepted work.
- Retain a protected local recovery journal and the durable decision corpus. Accepted maintainer decisions are also recorded on GitHub.
- Actions outage means visible pending operations, not an unsynchronized local write fallback.
- CI/approval events may reevaluate gates against an already accepted current review and finalize an eligible merge without launching AI. They cannot replace missing review or authorize new scope.
- A comment revision counter or local lease alone is not distributed compare-and-swap. No unqualified exactly-once transaction promise.
- **[R]** Events caused by Warden's own App must not re-trigger Warden work loops; workflows filter on the App's ID before acting.
- **[R]** Pace mutations to respect GitHub's secondary rate limits; honor `retry-after` and back off, leaving the remaining operations visibly pending rather than dropping them.
- **[R]** Cap closures per sweep run and per day (configurable). Excess eligible closures are deferred and reported, so a defect in clock logic cannot mass-close the backlog.

The concrete durable inbox and recovery protocol must pass a capability proof before live posting. Do not create a competing repository ledger file.

## 5. The eight task contracts

Each task has bounded inputs, an explicit result, evidence, proposed effects and a next state. No model session is kept open to babysit another system.

**[A] Proposed.** Code decides the order of the tasks, starts each session and acts on its result; no model does. One session at a time writes to a workspace, and other sessions may read, plan or review. Splitting a task between agents, or adding one, needs a replay in which the group does better than one session given the same tokens. Every loop has a named end and a named next step, listed in [ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md).

### Intake - deterministic Actions

Inspect metadata, template completeness and explicit routing rules; initialize adopted item state and labels. Possible similarity may flag a duplicate candidate but never establishes semantic duplication or silently closes it. Apply configured draft policy and queue semantic work. Do not claim root-cause analysis or mark any code reviewed.

### Triage - local AI

**Tools ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Triage has the tools, MCP servers and skills it needs to investigate the report: `read`, `glob` and `grep` by default, over the repository checkout whenever a lookup clone is available.

Investigate the report against current code, approved rules and relevant prior decisions. Confirm a bug only with suitable evidence; otherwise request precise information or escalate uncertainty. A bare failure report such as "it does not work" needs information rather than a not-actionable recommendation (owner decision 2026-12-02). Classify kind, finding severity and change risk separately. **[R]** Reuse a completed triage until the reporter or a maintainer adds material information, or relevant code or policy changes; a scan does not re-triage an unchanged issue. **[R]** A cause, fix or severity that the reporter asserts is a claim to verify, not a finding; the triage record says which parts Warden confirmed independently.

For features/enhancements, propose scope, observable acceptance criteria, approach, affected areas, interfaces, migration implications, blast radius, alternatives and unresolved questions. Approval is required before implementation. Triage owns this proposal; a separate design task is unnecessary.

**Decided 2026-11-27 (@trek-e).** A feature proposal may carry one throwaway spike ([Maddalone note](../research/TALK-MADDALONE-SOFTWARE-FACTORIES.md), proposal 1). When the proposal lists unresolved questions that trying code could answer (will an interface fit its callers, does a library do what is needed, how large is the change), Triage may ask for one bounded spike before the maintainer approves the spec. The spike runs in Implement containment (factory workspace, OS boundary, no tokens) on a scratch branch that is never pushed and is deleted after the run. Its output is a short report on the proposal card: what was tried, what worked, what it suggests for scope and acceptance criteria, and the diff size it took. Spike code never becomes the implementation, never seeds the test or fix session, and is not evidence for any gate. Triage itself stays read-only, and the maintainer still approves the spec. Basis: technical spikes are discovery work, separate from production work (Nanette Brown, SEI blog, 2021-05-24).

**[T]** The approved contract for a feature or enhancement is the acceptance criteria **and** the acceptance tests the Implement test session writes from them ([ADR 0014](../adr/0014-frozen-acceptance-tests.md)). The maintainer approves the tests, shown with their fail-on-base result, before the fix session runs; a material change to them is a scope change. Criteria should be written so a test can check them.

**[O]** Triage should read the code it judges because `not-actionable` decisions depend on actual behavior. Repository-enabled replay supplies an issue-base snapshot with `read`, `glob` and `grep`; Review uses a PR-head snapshot. A `citation` evidence item that names a path absent from the snapshot rejects the whole result (rule `citation-in-snapshot`, PR 224); measured on Triage, 2026-12-07: that rejection was 38 of the 48 rejected replies across three runs with tools ([report](../research/QWEN4-TRIAGE-TOOLS-DEFAULT-112-2026-12-07.md)), and after the repair prompt began naming the valid path form no whole attempt was rejected in 90 case-runs ([report](../research/QWEN4-TRIAGE-REPAIR-PROMPTS-112-2026-12-07.md)). Whether a rejected citation belonged to an otherwise honest result was not examined. Duplicate search across issues stays with Intake, which flags candidates and never decides them ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md)).

Confirmed/approved items never stale-close. Rejected product directions remain binding unless a maintainer revises them.

### Claim - deterministic Actions

Assign a volunteering contributor immediately. A human or an authorized agent may confirm work and supply the explicit delivery commitment; the assignee remains accountable. An unrelated commenter cannot claim or extend on their behalf.

Accept a claim only while the issue is eligible and unclaimed. The serialized writer checks current ownership before assigning; competing requests do not overwrite a contributor or factory owner. Explain a rejected/conflicting claim and never report assignment success before GitHub confirms it.

**Decided 2026-11-26 (@trek-e).** Before assigning, the writer checks whether GitHub can assign the volunteer. GitHub assigns only people who have commented on the issue, have write access or are organization members. When it cannot, Warden records the claim in the ledger, adds the claim label and posts a comment naming the claimant. The claim and its delivery window start at that comment and follow the same rules as an assigned claim. Warden never reports such a volunteer as assigned.

**Default initial delivery: 48 elapsed hours from assignment.** Confirmation does not start another 48-hour allowance. A complete ready-for-review PR and verification evidence are required; a placeholder, draft or knowingly partial implementation is not delivery. An earlier explicit commitment remains binding. Longer windows/extensions need maintainer approval before expiry; explicit maintainer holds pause takeover.

An explicit maintainer hold freezes the unexpired portion of the applicable delivery window. Record its reason, start and remaining time; on release publish the revised deadline. A material scope change needs a fresh approved commitment. Stopping Warden alone does not grant an extension or freeze contributor obligations.

Record timely submission before semantic review so unavailable AI, maintainer review or delayed CI does not falsely expire a plausible completed delivery. Ambiguous completeness waits for assessment rather than being closed merely because the Mac is offline.

An on-time, genuinely complete submission satisfies the initial obligation even if ordinary review finds defects. **A published blocking review starts a fresh 48-hour fix window; a subsequent substantive review round starts the next window.** Author acknowledgements, unrelated comments and placeholder pushes do not extend delivery deadlines. Waiting on the reviewer/CI does not count against the author. All durations are configurable and timestamps unambiguous.

On missed commitment, release assignment, close unfinished PR with explanation, keep the original issue open, and retain partial-work references for takeover. Enforcement is on the next successful sweep.

After three substantive contributor fix rounds, escalate to the maintainer if enabled blocking findings remain, even when each submission was timely. The maintainer decides whether to permit more rounds or arrange takeover. Do not automatically close an on-time PR solely for reaching this limit. Keep the counter with the claimed work across restarts/replacement PRs; waiting on that maintainer decision is not author inactivity.

### Implement - local AI, factory-owned workspace

**Tools ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Implement has the tools, MCP servers and skills it needs to solve the issue it is given, inside the factory-owned workspace and the sandbox.

Select an unclaimed confirmed bug within standing authority or an approved feature/enhancement. Respect active contributor ownership and the implementation-PR cap.

Recheck the current code/design before work. Material scope, acceptance-criteria, interface, migration or blast-radius changes require renewed approval; ordinary implementation details do not.

Start from trusted base on a factory branch. For takeover, read the abandoned diff as data, assess the approach, port sound contributions with credit, and complete the whole agreed solution. Never blindly execute its branch, hooks or installation scripts.

**[T]** Implement runs two fresh sessions ([ADR 0014](../adr/0014-frozen-acceptance-tests.md)). A **test session** writes the reproducer or acceptance tests from the issue or approved spec, without a fix; every new test must fail on the base. Warden then freezes them (paths and content digests in the ledger). A **fix session** sees the frozen tests and the spec, never the test session's reasoning, and is told the tests are read-only acceptance criteria, never "make the tests pass". The OS boundary denies writes to frozen paths and test, lint, coverage and mutation configuration; the executor runs the acceptance evidence from its own frozen copy and rejects any attempt whose frozen files changed (`frozen-test-modified`). A fix session that believes a frozen test contradicts the spec exits with `test-dispute`; the item returns to the test session once with that reason, or to `needs-decision`. Within an attempt, a bounded verify-and-continue loop owned by the orchestrator feeds the executor's own failure output back to the session ([ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md)); loop turns are not rework cycles or retries. **Decided 2026-11-25 (@trek-e), provisional:** for bugs under standing authority, the frozen reproducer plus the weakening and mutation checks are enough, and no maintainer looks at the reproducer before the fix session ("For now, yes, will need to test"). A standing order may still require a look. Pilot and replay testing must check this ruling (§11).

**Current implementation:** the initial fix session also receives trusted
failing-base check feedback; subsequent fix sessions receive failing-candidate
feedback. The test session's diagnostic summary is not explicitly handed off.
Since PR #229 (2026-12-05, ruling of 2026-11-29 in §9) the executor keeps the
whole captured output and its hash, and the verification loop has no turn limit
unless one is configured. A failing command
alone does not prove a faithful reproduction. The specification above is the
target, not proof that each gate is implemented or validated.

**Decided 2026-11-27 (@trek-e); details proposed in [ADR 0025](../adr/0025-several-candidates-chosen-by-evidence.md).** A repository may opt in to several independent fix sessions against the same frozen tests (default one, today's behavior). Every candidate goes through the same executor gates; among those that pass all of them, Warden picks by deterministic evidence only, never by a model's judgment. Only the chosen candidate becomes a PR.

Use the strongest appropriate reproducer, implement the approved change, and run trusted verification. Bug fixes normally need fail-before/pass-after; features need evidence against approved criteria. **[R]** If no static or dynamic reproducer can be made to fail first, Implement stops and returns the issue to Triage with what it tried, rather than submitting an unproven fix. Preserve baseline failures separately. Submit the validated PR-opening intent with scope, approach, acceptance evidence, verification, prior-work attribution and a **Merge Danger** summary of risk/blast radius. Opening a PR is not review or merge.

**[V] Proposed.** Before it starts, Implement reads the other open PRs that change paths its approved scope names, and the factory PR body lists them (§3 [V]); an overlap with an active contributor PR is shown and does not change who owns the issue. Separately, a replay arm tests stating the repository's activated checks (rule text and verifier command) to Implement and Rework before they write, against today's packet, on rework cycles per factory PR and findings per review over the cases both pass; it becomes the default only if it is not worse ([ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) amendment 2026-12-10).

**[T]** The PR description lists the frozen tests (paths, digests) separately from the implementation, and shows the proof from the executor record, never from model prose: each check's command line, exit status and a bounded output tail; the fail-on-base result; the mutation score and surviving mutants; holdout pass or fail by id.

**[R]** The PR description also states how Warden read any ambiguous acceptance criterion and lists the choices the approved spec did not determine, so a reviewer sees them first. These are reading aids, not approval. Where the spec is contradictory or a choice would change approved scope, interfaces or behavior, Implement abstains and routes the item to `needs-decision` instead of guessing.

**[R]** Factory commits satisfy the repository's DCO/CLA requirements. Contributor credit uses `Co-authored-by` trailers built from the contributor's GitHub-provided noreply address, never an address scraped from commit or comment text.

**[R]** Keep factory PRs within a configurable reviewable size. Work that would exceed it is split into approved, separately mergeable steps, or returned to `needs-decision` with a proposed split.

**[S] Decided 2026-11-26 (@trek-e).** Factory PRs add no planning or design documents unless the issue asks for them; adding them is scope expansion.

**[S] Decided 2026-11-26 (@trek-e).** A rule cited to skip or narrow work must resolve to real `.github/ORDERS.yaml`, `.github/warden.yml` or approved spec text; an unresolved citation is a finding (ADR 0018).

**[S]** An estimate of effort, impact or feasibility is a model claim, not a reason to abstain on its own (ADR 0018).

### Review - local read-only AI and deterministic gates

**Tools ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Review has the tools, MCP servers and skills it needs to review the change: `read`, `glob` and `grep` by default, over the head checkout whenever a lookup clone is available, never the patch alone by design. "Read-only" describes what the tools may change (nothing), not a limit on what the reviewer may look at.

Review candidate changes against relevant base context, approved requirements, rules and prior decisions. Gather symbol/reference/impact evidence, inspect verification and detect control weakening. Findings name severity, precise location, rationale and required correction.

**Decided 2026-11-26 (@trek-e).** On contributor PRs Warden submits only `COMMENT` reviews, never `APPROVE` or `REQUEST_CHANGES`, and nothing Warden posts counts toward required reviews. Its pass or fail is reported as Warden's own check run on the reviewed head, which a repository may make a required check.

- Reuse accepted findings for unchanged review inputs.
- On a new head, review the delta and revalidate unresolved findings; assess affected surrounding behavior.
- Material base/policy changes can invalidate prior evidence.
- Material new evidence invalidates affected review conclusions with an auditable reason, even without a new head; do not repeat already accepted review merely because a comment arrived.
- CI/approval-only updates reevaluate gates without another model review.
- Failed/interrupted attempts may retry and are auditable; they are not duplicate completed reviews.
- Use independent verification of evidence; model self-reported success is not a trusted check result.
- **[R]** After a rebase, force-push or update-branch, compute the delta by patch equivalence against the reviewed commits (an interdiff), so a base merge or rebase alone does not trigger a full re-review and a rewritten commit is not hidden.
- **[R]** Bind each posted review to the reviewed `commit_id` and validate every inline position against that diff before posting. Give each finding a stable fingerprint (rule, anchor, normalized location) so a repeated finding updates the existing one instead of posting a duplicate. Cap findings per review (configurable) and rank them by severity; the ledger keeps the full list.
- **[R]** A diff that GitHub will not return in full, or that exceeds the configured reviewable size, is reported as too large to review reliably and routed to the author or maintainer with a request to split. It is never partially reviewed and passed.
- **[T]** Review reads the contract first: the spec or issue, the acceptance criteria and the test diff, then the implementation. It checks the test diff against one focused list (deleted or weakened assertions, widened tolerances or timeouts, new retries, regenerated snapshots, `.skip`/`.only`/`todo`, changed test-runner, coverage or mutation configuration, tests moved out of the test globs, tests that assert on the implementation's own output) and reports each hit as a located finding ([ADR 0015](../adr/0015-contract-review-human-gate.md)). A surviving mutant on a changed line fails the mutation check (decided 2026-11-25, [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md)).
- **[T]** Review runs in a fresh session and records the writer's and reviewer's model ids and families on the verdict. **Decided 2026-11-28 (@trek-e):** a fresh context of the same model is a new reviewer ("new context makes same model a new reviewer"), and no different family is required. Same-model review is reported as such. The question is revisited only if replay statistics show a model missing defects in its own PRs more often than in other models' PRs (§11).
- **[R]** Review also reports spec gaps and conflicts: an approved criterion the change cannot satisfy as written, or behavior the spec does not determine. These route to `needs-decision`, not to the author.
- **[S] Decided 2026-11-26 (@trek-e).** Review checks the implementation, not only its tests, for special-casing (gamed tests): code that branches on a literal identifier, property name, file name or test input so that a check passes (Sumner's example: any object reading a property named `archive` treated as using one API). This is a finding even when every test and benchmark passes.

**[O]** Every output rule the Triage and Review prompts state lives once, in a rule table beside the task's schema: the text the prompt shows, the hard limit the schema is built from, an optional softer target, and either its deterministic check or the mark `judgment`. Prompt rules, schema limits and post-schema checks are generated from that table, so they cannot disagree, and a test fails if the prompt states a rule the table does not hold. When a replay miss has a deterministic form, the fix is a check, not more prompt text. **[U] Proposed:** prompt text states the goal, the reason for each kept rule and what a finished reply is; a rule a control already enforces is stated once without capitals; method scaffolds (the triage diagnostic method, the review `method` rule, the Implement debugging method) are judgment rules each tested by a trimmed-prompt replay arm on the pool model, not removed on frontier evidence; no prompt asks a model to write out its reasoning, while a short rationale per finding stays an answer field ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) amendment, 2026-12-09). The replay report counts findings whose line is not in that file's diff separately from other false findings; they are not rejected until the owner rules on the counts ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md)).

**Decided 2026-11-24 (@trek-e).** A finding is a finding, no matter when it is found: a later review round may raise a finding on code that was already reviewed and has not changed.

*Evidence (2026-12-11, [Kiro Crew talk note](../research/VIDEO-dhlpFrzDyoU-kiro-crew-software-factory-2026-12-11.md)).* A vendor team reports that a reviewer whose every comment had to be fixed never settled, and that it now lets non-blocking findings pass; its public review prompts require a concrete trigger, path and outcome for any block and name already-ruled findings as not to be raised again. The ruling above is unchanged. Proposal, not applied: when the pilot ledger exists, report rework cycles caused only by nit or minor findings, so the nit ruling can be checked against Warden's own data.

**Decided 2026-11-24 (@trek-e), revised 2026-11-25.** Red CI does not skip review. Review finds what is failing in the repository's GitHub Actions checks. On factory PRs Rework applies the fix. On contributor PRs Warden is a review agent only ("Yes, review only", 2026-11-25): it reports the cause as a finding, and may include a suggested change, but it never pushes commits to the contributor's branch; addressing it is up to the contributor. This replaces the 2026-11-24 ruling that let Warden push fixes for failing checks to contributor branches.

- Where the repository requires maintainer approval before workflows run on a contributor's PR, the most Warden does is approve or not approve that run ("at most we would approve/not approve CI runs"). A run Warden does not approve stays waiting for the maintainer.
- **Decided 2026-11-27 (@trek-e):** Warden approves a waiting workflow run only for the exact head commit it has reviewed, and never for a PR that changes `.github/workflows/` or any other human-gate path; those runs wait for the maintainer. Approving lets the contributor's code run in the repository's CI, and GitHub's own guidance for this step is to inspect the changes first, especially `.github/workflows/`.
- Capability tests must prove the App can approve a waiting fork-PR run with the permissions it holds before this is live. GitHub documents the approve endpoint for first-time contributors from public forks; its use with an App installation token is unproven.

**Decided 2026-11-24 (@trek-e).** Review depth and the handling of uncertain findings are user-configurable. The maintainer pre-selects an option such as maintainer go/no-go, dropping findings below a configured confidence level, or another supported option. Dropped findings stay recorded in the ledger.

**Decided 2026-11-24 (@trek-e).** Maintainers can post commands on a PR to force a full review or to dismiss one finding; a dismissed finding stays dismissed until its code changes. A command is authorized by its author's numeric ID as a configured maintainer, never by its text.

Review never edits code. Route factory findings to Rework, contributor findings to the author, and genuine decisions to the maintainer. Record the completed review identity only after validation. If all gates pass, submit the merge intent; never report merged until GitHub confirms it.

**[P]** Review flags complexity beyond what the issue or approved spec asked for: speculative generality, duplicate safeguards, extra layers or unused code (Google's reviewer guide: "Reviewers should be especially vigilant about over-engineering"). Validation at a trust boundary is never in this class. The finding names what to remove or asks for the reason. **Decided 2026-11-28 (@trek-e):** "overbuilt is a bug, issue should have checks and going beyond is not accepted without a modification to the issue and re-approval". The finding blocks merge like other findings. Work beyond the request is accepted only after the issue or spec is changed to ask for it and approved again.

**[P]** A repository may configure a review panel: two or more reviewer models from different families, each in a fresh session on the same inputs. Findings merge by fingerprint and record which reviewers raised them. Agreement may serve as the confidence measure for the owner's "drop below confidence" option; it never approves a merge. Review runs once per reviewed head and configuration, and is never re-run on an unchanged head to reach a clean result; a maintainer command can still force a full review (ADR 0021). **Decided 2026-11-28 (@trek-e, "Yes, open the PR"):** the panel is opt-in and off by default, and is built after the pilot, not in the MVP. Agreement may serve as the confidence measure only once replay shows that dropping by agreement drops no true finding. Blocking findings never drop, whatever the agreement count.

### Rework - local AI, factory branches only

**Tools ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Rework has the tools, MCP servers and skills it needs to address the named findings, on factory branches only.

Address named current findings without unrelated scope expansion. Contributor branches are never edited (§5 Review, revised 2026-11-25). Run relevant verification and return the new head to Review; Rework cannot mark itself reviewed. **[T]** Rework sees the same frozen tests and the same verify-and-continue loop as Implement. A finding that a frozen test is itself wrong goes to a new test session and a new freeze, recorded with that finding; a test change never travels inside a fix commit.

Count completed rework cycles separately from failed launches, retries and reviews. After three cycles, escalate only if findings remain unresolved. Success on cycle three is success, not automatic escalation. Resource exhaustion checkpoints and reports unfinished work rather than manufacturing a pass.

Persist counters across manual scans, process restarts and replacement PRs for the same factory work. A completed fix attempt that returns no progress still consumes a cycle; it cannot renew the allowance indefinitely. Failed launches do not consume rework cycles but have their own bounded, persistent retry accounting and an explicit exhausted/blocked outcome.

### Sweep - deterministic Actions

Reconcile ledgers, label projections, holds, claims, delivery obligations, stale response obligations and uncertain operations. Report last successful sweep and overdue work; schedules are not exact-deadline guarantees. Decided 2026-11-28 ([ADR 0026](../adr/0026-external-dispatch-for-sweep.md)): an external scheduler (for the MVP, `launchd` on the operator's Mac) starts Sweep through `workflow_dispatch`; GitHub's native `schedule` is only an optional backup; every sweep is idempotent, so a late, dropped or duplicate run does no harm and the next run catches up.

| Obligation | Default | Clock/exemptions |
|---|---|---|
| Initial contributor delivery | 48 elapsed hours | From assignment; maintainer-approved exceptions |
| Review fixes | 48 elapsed hours per substantive blocking review round | Waiting for review/CI is not author work owed |
| PR response silence | Nudge at 48h and 72h; close at five days | Only while explicit author response/change is owed; author push/comment/review reply resets silence, not delivery |
| Reproduction information | 14 days | Only requested reporter information |
| Other reporter information | 28 days | Only requested reporter information |

Never stale-close unreviewed PRs, confirmed/approved issues, `keep-open` items or items waiting on maintainers. Maintainer-designated drafts are exempt when drafts are enabled. Factory comments and CI do not reset author clocks. The five-day silence policy cannot override an earlier delivery deadline. All closure messages explain the reason, retained issue and return path.

**[R]** Editing the ledger notifies no one. When the author owes an action (new findings, a nudge, a deadline), Warden posts a new comment or review. A nudge lists what is still owed, the date the item will close and how to ask for an exemption.

**[R]** Every Warden comment says how to reach a human maintainer. The repository links one short pinned explanation of how Warden works, its clocks and how to appeal, so contributors are not surprised by automated state.

**[R]** GitHub disables scheduled workflows in a public repository after 60 days without repository activity, which matters only if the native backup is turned on. Sweep records each successful run; `warden status` shows the last one, and a missed schedule beyond a configured interval raises an alert rather than silently stopping clocks.

**[V] Proposed.** For each PR Warden merged, Sweep records the result of the repository's checks on the merge commit, on the branch it merged into, against that PR's merge cohort. A failure is a post-merge check failure, its own outcome type, not an escaped defect until a maintainer confirms the PR caused it; Retro lists it with the PRs merged since that branch was last green, and `warden status` shows the count. Warden never reverts on it, and a merge commit with no checks is shown as "no checks ran", never as green ([ADR 0018](../adr/0018-measured-not-estimated.md), 2026-12-10).

### Retro - local AI, manually invoked

**Tools ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Retro has the tools, MCP servers and skills it needs to review decisions and escapes over the window; the current Retro session is given none yet only because none has been qualified for it, not by design.

Review maintainer decisions, corrections, escapes and repeated failure patterns over the review window. Prefer design prevention, then static rules, behavioral checks, then prose. Propose justified improvements as a PR with examples, expected effects and validation.

Maintain the decision corpus; propose narrowly scoped standing-authority expansions only with outcome evidence. Human approval is required before authority expands. Weekly retrospection is an operating cadence, not a hidden scheduled AI daemon. "No justified rule change" is valid; never invent a weekly rule quota.

**[R]** Tag each escaped defect and accepted finding by origin (spec, design, code or bad fix) and track how often factory fixes introduce new defects. Retro inputs include reverted factory PRs, escaped defects, findings maintainers overrode, timeouts and abstentions. Retro may also report proposed changes to Warden's own prompts, defaults or configuration in its scan report; it never edits Warden's package or its own authority. **[J]** Retro may also list recurring maintainer review comments and dismissed-finding reasons as candidate repository checks, each with a scope, a verifier or the mark `judgment`, provenance and a named owner; it still only proposes, and a candidate with no owner cannot be activated ([ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md)).

**Decided 2026-11-24 (@trek-e).** Measure structural erosion on factory-authored PRs (verbosity, duplication, complexity trend) before widening Implement authority. Retro also looks at the factory's merged changes over the window together, not only one PR at a time: whether they stay coherent with each other and with the approved design, or drift through duplicated helpers, diverging patterns or growth in touched modules ([Dill](../research/TALK-DILL-ZOMBIE-UI.md) candidate 1). Retro still only proposes.

**[S] Decided 2026-11-27 (@trek-e), replacing a plain previous-run comparison at his direction.** Retro and each scan report include a weighted, robust scorecard of the §11 metrics, taken from ledgers. Each metric is judged against the median and median absolute deviation of a rolling baseline of comparable runs, with p-chart and EWMA limits that must be breached in both a long and a short window. Weights are set in `.github/warden.yml` and shown; by default, safety metrics (escaped defects, reverted factory merges, maintainer overrides) weigh more than throughput metrics. The weighted composite is a summary shown with its parts, never a gate, and a breach in one metric cannot be offset by others. Below a minimum sample the card says "insufficient data". The previous run is shown as one column. Proposed, still open: Retro also lists abstentions whose stated reason was a model estimate (ADR 0018).

**[S] Decided 2026-11-27 (@trek-e).** Retro also reports a model scorecard: replay regression and capability results per model, with confidence intervals, and live rates from ledgers (maintainer overrides, dismissed findings, abstentions, rework loops, reverted factory merges) scored as above. A rate outside its limits is a Retro finding that the model's behavior changed. Retro samples session transcripts each window (ADR 0018).

**[S] Decided 2026-11-26 (@trek-e).** When a model's live rate goes past its control limit, Retro flags it and auto-merge also pauses for that model; its verdicts cannot make a PR eligible for auto-merge until the pause is lifted. Only the maintainer lifts it, and only after the model's regression set passes again on replay.

## 6. Drafts and backlog adoption

Draft PRs are disallowed by default, explicitly configurable. Close newly opened drafts and PRs converted to draft while disabled, with explanation and a ready-for-review return path. Never silently mark unfinished work ready. Closing a draft alone does not revoke a valid delivery commitment. Enabled drafts still cannot merge.

Before adopting existing backlog, show a dry-run inventory and require operator selection/approval. Initialize only approved items; imported commits are not reviewed automatically. Existing drafts require a deliberate adoption decision, not mass closure. Previously waiting items receive the full published notice/response window after adoption; never retroactively mass-close old work.

Preserve existing contributor ownership and valid maintainer-approved commitments. When introducing a delivery obligation to an existing claim, publish its new window from adoption notice, not the historical assignment date. Adoption cannot manufacture an already-expired commitment.

## 7. Quality and code intelligence

### Static-first correction ladder

1. Design away invalid choices where possible.
2. Enforce structural requirements through types, compiler, lint and dependency-boundary rules.
3. Verify runtime properties through appropriate behavioral/integration/recovery checks.
4. Use prose for residual judgment, not as a substitute for enforceable constraints.

Agent-authored test count and coverage are not correctness evidence. Structural fixes may use static fail-before/pass-after checks; behavioral defects require dynamic evidence. Races, timing, recovery and side effects cannot be established by lint alone.

Protect verification controls: disabled lint rules, broadened exclusions, suppressions, skipped tests, weakened assertions and bypassed required checks cannot manufacture success. Weakening requires maintainer approval. Legitimate expectation changes still need review against approved requirements. **[R]** New inline suppression or ignore comments, and code comments that justify a workaround instead of fixing it, count as weakening. **[T]** So do focused tests (`.only`, `fit`, `fdescribe`), widened numeric tolerances, raised timeouts or retry counts in tests, regenerated or bulk-updated snapshots, changes to test-runner include/exclude or mutation configuration, and test files moved out of the configured test paths.

**[T] Test-quality evidence** ([ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md)). Green is necessary, not sufficient. Where a tool exists for the repository's language, the executor runs mutation testing scoped to the changed files and lines, on factory and contributor PRs alike. **Decided 2026-11-25 (@trek-e):** "if a planted bug survives then it needs to be identified and failed as a check. bugs that aren't detected are just as bad as ones that are." Every surviving mutant on a changed line is identified by file, line and mutation, and fails the check, so the PR cannot merge until the tests catch it. The score is recorded but is not the gate. **Decided 2026-11-27 (@trek-e):** only the maintainer clears a surviving mutant that cannot be killed (an equivalent mutant), with a maintainer command that names that one mutant and gives a reason, recorded in the ledger like a dismissed finding. The clearance lapses when that code changes. Warden never marks a mutant equivalent itself, and an inline disable comment counts as weakening. The test session prefers property-based tests with a stated oracle or metamorphic relation for pure logic. **Hidden acceptance checks, decided 2026-11-25 as a pilot** ("if that acutally works shure"): for an approved feature, a separate holdout session writes a few checks from the issue or approved spec and the base code only, never from the coding session's context. They are kept in the protected operator store and run only by the executor; no session sees them. They run in shadow and replay first and become a gate only on the evidence in ADR 0016. **Decided 2026-11-27 (@trek-e):** the pilot becomes a gate after at least 3 confirmed catches (real defects, as the maintainer judges, that the frozen tests, the mutation check and review all missed) and at least 60 pilot runs with no failure the maintainer judges a wrong check. By the rule of three, 0 wrong checks in 60 runs puts the wrong-check rate below 5% at 95% confidence. An unsupported check is reported as unsupported, never as a pass.

**[R]** When a new static rule meets existing violations, apply it as a ratchet: it gates new and changed code immediately, records the existing violations as a baseline, and the baseline may only shrink. Factory work does not fix unrelated baseline violations as a side effect. **[G]** The rule matches the migrated form of the old pattern as well as the old syntax, so a rewrite that keeps the defect still fails. Factory work may delete a baseline entry and never add one, and the rule configuration and baseline sit in the protected paths above. Evidence is one speaker's benchmark on frontier models (ADR 0032); local-model behavior is unmeasured.

The trusted executor captures command, inputs, exit status, output and artifacts independently of the model. Compare trusted baseline and candidate results. Do not fix unrelated baseline defects or describe them as passing. Auto-merge blocks without meaningful evidence unless an explicit scoped maintainer exception applies; required GitHub checks never bypass.

**[S] Decided 2026-11-26 (@trek-e).** The executor records for each test it runs whether it is byte-identical on the trusted base (pre-existing), modified, deleted or added. The card always shows which tests existed before the change and lists that evidence first. Auto-merge is blocked when the PR edits or deletes a pre-existing test, which the card always calls out, or when the PR is labelled a refactor or bug fix and no pre-existing test covers the changed code. New features are not required to have a pre-existing test, since none can exist; their new tests get extra review or independent checks. Pre-existing tests are independent evidence (Feathers' characterization tests); a test edited in the same PR is the red flag.

**[S] Decided 2026-11-26 (@trek-e).** New feature or bug-fix behavior on existing code is tested by new cases inside the test file or suite that already exercises that unit, reusing its fixtures, without editing existing cases. A new test file, harness or fixture set is created only for a new unit (function, module or class) with no test home; otherwise it is a Review finding. Decided 2026-11-27: where mutation checks run, the card lists added tests that killed no mutant the pre-existing suite missed. This is shown on the card only; it is not a finding and does not block merge (Software Engineering at Google ch. 12; Shi et al., FSE 2014; ADR 0017).

**[S] Decided 2026-11-26 (@trek-e).** For behavior-preserving scope (refactor, performance, dependency update, port), a repository may enable differential checks, which are off by default: base and candidate run on the same inputs, and any difference is a finding. Generated inputs and fuzzers count only if they catch a planted defect in the same run; an unsupported language is reported as unsupported, never as a pass (ADR 0017).

### Lookup, graph analysis and SDK enforcement

Robust code lookup is required, not silently replaced by text matching alone. Require definitions/references with verifiable locations; distinguish precise from heuristic answers. Associate evidence with repository, base/candidate revision or worktree content, compiler/SDK context, freshness and degradation. Assess callers, interfaces, package boundaries and diff impact.

The [researched comparison](../research/CODE-INTELLIGENCE-OPTIONS.md) retains Omnigraph, GSD Atlas, SCIP/scip-typescript, CodeGraphContext and other alternatives. Omnigraph's MIT graph storage is not a ready-made source index. Atlas offers useful local lookup, but current SDK packs and enforcement hooks are not shipped.

**Approved evaluation approach:** use compiler/language-service lookup as the baseline and evaluate pinned Atlas plus one viable graph/index alternative (SCIP or CodeGraphContext) alongside it. Keep Omnigraph as a possible storage layer, not a claimed source index. Measure graph-specific impact value, accuracy, citations, revision correctness, latency, memory and local token overhead before selecting a mandatory graph dependency. Keep the provider replaceable; no requirement to build a general graph platform. The exact graph provider follows the measured comparison rather than another speculative product commitment.

SDK enforcement means checks against actual supported SDK/API versions and deployment targets, not simply that a model queried a graph. Use compiler/type/lint/compatibility tooling and deterministic authorization. Report unsupported checks explicitly. Retrieval never grants authority or establishes a successful verification gate. If an index is unavailable, an approved alternate lookup may continue; missing required evidence remains a blocker.

**[C]** Material lookup relationships carry their source location and revision, the producing tool/version and whether they are compiler-resolved, directly extracted, heuristic or model-proposed. Derived relationships link their source relationships and derivation rule/version. A consumer can trace an answer to those records without requiring an RDF store or PROV-O serialization. Graph inference never establishes an authorized approval, verification success or equivalence between distinct GitHub numeric actor IDs; those checks still use the authoritative records and independently captured evidence ([ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md)).

Unshipped Atlas SDK packs are not an MVP prerequisite. This does not remove reliable lookup, graph evaluation or the SDK-enforcement objective from scope.

Publish supported languages, compiler/SDK versions and verification coverage with the tested matrix. A portable factory core does not imply proven checks for every repository or language; unsupported mandatory checks block autonomous completion rather than becoming an implicit pass.

## 8. Maintainer decisions and learning

The durable decision corpus stores approvals, denials, original reasoning, scope, evidence, policy context and subsequent outcomes. Distinguish maintainer rulings from agent suggestions; scope by repository and authorized identity. MVP learning is retrieval, not model training.

Compare proposals with applicable prior denials. A denial is effective even without a reason; request the reason for future learning. Material new evidence may justify an explicit reconsideration request linking the old ruling and explaining what changed, alternatives and mitigations. Never silently ignore a final ruling. Conflicting maintainer decisions escalate.

Historical agreement may improve recommendations and identify classes suitable for standing pre-approval. Only an approved standing-order change authorizes new scope; do not silently transfer authority between maintainers or repositories.

**[A] Proposed.** A long run of approvals is not enough by itself to suggest that a class of decision be handed over. The suggestion also shows how those decisions turned out: reverted, reopened, overridden, or not known yet ([ADR 0041](../adr/0041-the-judge-takes-delegated-decisions.md)).

### Decision cards and channels

**Tools ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Any AI step that drafts a decision or design card has the tools, MCP servers and skills it needs, on the same terms as every AI-facing function.

Discord is the first quick-approval channel using outbound Gateway connectivity; no public approval ingress is required. Explicitly map Discord user IDs to authorized maintainers. A guild role/display name alone is insufficient.

**Decided 2026-11-27 (@trek-e):** "Link-only for MVP". MVP Discord cards are notifications only: each shows the item, a link to it on GitHub and the exact `/warden approve` or `/warden deny` command to post there, with no approve or deny button. Every decision is a verified maintainer comment on GitHub. Approve and deny buttons, the Gateway helper that would receive their clicks, the Discord user-ID mapping above and stale-click protection come after the pilot. The card content rules below apply to link-only cards as written.

Cards show linked work, proposal/revision, applicable policy, risk/blast radius, verification/CI evidence, open findings, recommendation and precise approve/deny meaning. **[T]** For implementation work, the card leads with the contract: spec or issue, acceptance criteria, the frozen or changed test diff with its fail-on-base result and test-diff scan hits. The implementation diff is linked. For a boundary change the card carries the proposed design as decision-matrix questions (decided 2026-11-25, §3; [ADR 0015](../adr/0015-contract-review-human-gate.md)). Persist the accepted decision on GitHub before acting. Stale clicks, silence, duplication and unauthorized identities do not grant permission.

One-time action cards expire after 24 hours by default, configurable, and may invalidate earlier with changed revision/policy/evidence. Approved feature scope/design persists until materially changed; daily reapproval is not required.

**Decided 2026-11-24 (@trek-e).** If an item is set for maintainer review, it waits for the maintainer review, however long that takes. Maintainer absence never turns silence into approval.

Retain a GitHub-native decision path when Discord/helper/local AI is unavailable. Only approved non-sensitive summaries go to Discord, not source code or private transcripts. A recorded approval does not start an AI scan or override GitHub-required approvals.

**[P]** The maintainer may name attention classes in `.github/ORDERS.yaml`: paths they read before merge (`read-before`, which floors at a maintainer decision with the full diff inline), paths they read after merge (`read-after`, listed in a periodic digest of merged changes without blocking auto-merge), and everything else (`evidence-only`, today's behavior). No paths are named by default. A boundary class always wins over an attention class. An unread digest changes nothing (ADR 0020). **Decided 2026-11-28 (@trek-e):** all three modes are offered, and the lighter modes apply only to PRs from trusted sources: "only from trusted sources, contributor pre from forks or non-trusted sources, no." A contributor PR from a fork or another untrusted source always gets full review, whatever attention class its paths have. The `read-after` digest goes out weekly, with the Retro run ("Yes, open the PR").

## 9. Runtime, containment and recovery

Preflight repository identity, supported harness/model, approved endpoint resolution, configuration, policy, isolation, credential status and applicable budgets. Reject malformed or unsupported effective configuration explicitly.

**LiteLLM OpenAI-compatible gateway option:** an experimental explicitly selected loopback broker is implemented for replay only and records the upstream origin. It cannot qualify an endpoint or activate live work. Full direct gateway integration remains planned. Bind any future live endpoint to the exact model ID, credential reference, confirmed limits/capabilities, repository classification ceiling and cost/grant policy; keep credentials outside prompts and candidate execution, and allow only approved upstream access. VS Code configuration does not configure Warden's isolated OpenCode process. An automatic routing alias does not establish the underlying model identity or cost. See [connection research](../research/LITELLM-INFERENCE-PROVIDER.md) and the [replay reference](../replay-reference.md).

Each manual scan snapshots eligible work, processes actionable items serially in fresh sessions, checkpoints at limits, reports completed/pending/blocked/deferred work and exits. New arrivals and newly actionable AI work wait for a later scan. Do not spend a session waiting on CI or approval.

Use explicit priority and age-based fairness, not model-selected queue order: authorized urgent/security work first, review/rework that finishes existing PRs next, then other actionable review/triage and new implementation. Configure capacity/aging so approved features cannot be permanently starved by incoming bugs. Skip blocked items, retain their age, and report deferred counts/reasons. Urgency never bypasses authority, verification or the implementation-PR cap.

Before live activation, publish measured pilot values for applicable item, model-turn, wall-time, context/resource and operation-retry budgets with the tested hardware/model matrix. Distinguish retries from rework cycles and task completion; no unmeasured session or prompt limit is a default.

**[R]** Set budgets per task from measured runs on the tested model and hardware, not one shared constant or an assumed context threshold. A session that hits a budget ends with a distinct `timed-out` or `budget-exhausted` outcome, recorded and reported separately from pass, fail and abstain, and it never yields a partial result as success.

**Decided 2026-11-29 (@trek-e):** "i want it removed, i want every limit removed that isn't measured we can't measure if we limit it already". No session budget (model turns, tool calls, wall time), prompt-size limit or finding count or length limit has a default until a run measures it: an unset budget is no cap, and replay reports each task's measured turns, tool calls, wall time, prompt characters, largest input and output tokens per turn, findings per accepted review and longest finding text so the values can be set from those numbers. The finite pilot values this section requires before live activation are set from those measurements. Limits a rule above requires stay: the configurable posted-findings cap (§5 Review), the configured reviewable size when an operator sets one, and the attempt count. **Decided 2026-12-07 (@trek-e):** "Remove it", on the one repair round per attempt: no rule above required it and no run measured it. A rejected reply is repaired in the same session until a reply is accepted, repeats the one before it word for word, or a session budget ends it (e6cee57); with that change no whole triage attempt was rejected in 90 case-runs, against 9 before ([QWEN4-TRIAGE-REPAIR-PROMPTS-112-2026-12-07.md](../research/QWEN4-TRIAGE-REPAIR-PROMPTS-112-2026-12-07.md)).

**[U] Proposed ([ADR 0036](../adr/0036-sessions-see-their-limits-and-can-report-a-broken-environment.md)).** Every limit that applies to a session is stated to it: at the start, each budget that is set and the loaded context window; in each verify-and-continue turn, its turn number and any turn or wall-time limit set. A limit that is not set is not mentioned, and the runner still enforces every budget itself. Any cut to an input is stated where it is made, with the original size; an unmeasured cut is removed instead (the 20,000-character takeover cut in `implement/slice.ts` is the known case). Every task result may carry one optional `environmentProblem` (`environment`, `missing-input`, `tool-failure` or `contract-ambiguous`, with a short detail and no secrets or file contents). A report never replaces the verdict, never fails the item and never uses an attempt; it is shown in the run report and `warden status`, grouped, and counted with an outage when the endpoint also failed. The session gets the same fixed acknowledgment every time. `test-dispute` keeps its own path. Basis: Anthropic's guidance to show the model its real limits and give unattended runs a way to report problems ([unhobbling note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md)); budget research (TALE) found too-small budgets backfire on small open models too. No limit is added. Done in #309: the output contract and each verify-loop feedback turn state the limits in force, the takeover cut is removed, and the result field is recorded in the run report, `warden status` and replay; a `tool-failure` or `environment` report is counted with the outage when the run's loopback forwarder could not pass a request on (an endpoint reached directly has no forwarder, so an outage there is not detected). A triage replay on the live model recorded reports on a healthy and on planted broken cases ([report](../research/QWEN4-ENVIRONMENT-REPORT-PLANTED-REPLAY-2026-12-10.md)); a tool planted to fail silently was run on 2026-12-11 and 2 of 6 sessions reported it (section 5 of the report). A missing report does not show a sound environment: 7 of 12 and 4 of 6 planted sessions made none.

**[R]** An approved inference service that is down, unloaded or out of resources is not an item failure. The scan stops, releases its leases and reports the outage; no item's retry or rework allowance is consumed. Authentication, quota and protocol errors are reported distinctly without switching endpoints.

**[R]** Run at most one scan per instance at a time, enforced by a local lock. Keep the host awake during a scan where the OS allows it. Leases carry an expiry, so work held by a scan that crashed or a host that slept is reclaimed as interrupted, not counted as failed.

**[R]** A comment, push or decision that arrives after a scan's snapshot is not injected into the running session. Before posting, the writer's re-read detects it; an effect it could change is deferred to the next scan, which sees the new input.

**[P]** A quantitative fact that Warden stores for a later session (a record count, a size, a timing, a test count) carries when and from what it was measured. A later session re-measures it before a decision rests on it; a stored value alone is a claim, like other model output.

**[P]** Preflight records each model's identity as the endpoint reports it: endpoint, model id and pinned version or weights digest. A model new to the pool, or one whose identity changed, must qualify itself on replay before its verdicts can make a PR eligible for auto-merge (ADR 0022). **Decided 2026-11-28 (@trek-e):** "should be able to self review, pass within a certain high accept rate, and then surface if not passing at that self accept rate. need to define rate of improvement or degradation" [sic], with the definition below accepted ("Yes, open the PR"). A model qualifies when every case that decides auto-merge passes on every trial and it meets the §11 bar (90% agreement on blocking findings and triage, every critical case detected). When it replaces a model, the paired difference on the same cases is computed with a 95% interval: it is degraded unless the interval rules out a drop of more than 5 percentage points, and improved when the whole interval is above zero. A model that qualifies and is not degraded counts with no maintainer step. One that fails or is degraded comes to the maintainer as a decision card, and its verdicts stay out of auto-merge. A one-off frontier escalation follows the same rule. The 5-point margin is Warden's own number. The 2026-11-26 rule for a model that drifts in live use is unchanged: only the maintainer lifts that pause.

**[H]** A qualification covers one configuration: the model identity above, the harness name and the major version the run reported, the settings that change model behavior (thinking or reasoning mode and effort, sampling temperature, context compaction), and the digest of any adapter loaded on the base weights. A change to any of them is a new configuration under ADR 0022, and comparisons run within one configuration. A public benchmark score, even one measured under the same harness, never qualifies a model. Basis: the same base model with per-harness adapters scored differently under each harness and with thinking on or off, and its authors say results cannot be compared across harnesses ([HARNESS-ADAPTERS](../research/HARNESS-ADAPTERS-AT-SCALE.md), lesson A). This does not change the 2.x range ruling (ADR 0004), which decides what preflight accepts, not what has qualified. **Decided 2026-11-28 (@trek-e):** "Major or settings only": a new harness major version or a settings change requalifies; a minor or patch release of the same major version keeps the qualification, while replay still runs on it under ADR 0018.

**[U] Proposed ([ADR 0033](../adr/0033-per-model-interaction-profile.md) amendment).** Every session names its effort explicitly from the model's profile; a server or API default is never relied on, because defaults differ between models and releases (Qwen3.8 `low` and Qwen4 `high` on mlx-serve; on Anthropic's API `medium` for Opus 5.5 and `high` before it). When replay shows shallow or early-stopping replies, the first arm is a higher effort, then a named stop to avoid, and only then other prompt text. A model whose thinking cannot be turned off refuses an `off` profile at load. The starting effort per task is chosen by replay.

**Tools by default ([ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)).** Every AI-facing function (Triage, Implement, Review, Rework, Retro, replay, cards, and any future one) gets the tools, MCP servers and skills it needs; replay runs with tools on, and patch-only is the explicit `--patch-only` opt-out for comparison. Containment and the ADR 0030 route for joining are unchanged.

**[M]** The tool surface is part of the configuration. Each session records its allowed tool names and, for any MCP server, the server name, exact version or digest and a digest of the tool list it reported after Warden's allowlist; a change to any of them is a new configuration under ADR 0022. Warden classifies tools as read-only by exact name from its own table, never from a server's annotations. Preflight fails closed on an unrecorded server or tool list. An MCP server joins or leaves only by a replay with and without it, including an overlap check; none is adopted today. See [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md), the [Shrivastava note](../research/TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md), and the [MCP shortlist](../research/MCP-CANDIDATES-FOR-WARDEN.md).

**Decided 2026-11-27 (@trek-e):** "Yes, that works". Any registered endpoint tier that the maintainer approves for the auto-merge gate may give an auto-merge verdict, and every review and auto-merge verdict records its tier, endpoint and exact model id in its provenance ([MODEL-CONNECTIONS](../research/MODEL-CONNECTIONS.md)). This follows the owner's 2026-11-24 direction that Warden is never local-only: "Local models are not what auto merge verdict rests on." **Decided 2026-11-28 (@trek-e, "Yes, open the PR"):** a remote or frontier endpoint is used only under a standing grant in `.github/warden.yml` that names the endpoint, the exact model id, the most sensitive repository classification it may receive, a monthly cap and a per-task cap. A task that reaches a cap ends as `budget-exhausted` and never falls back to another tier. Any change to the endpoint, model or classification voids the grant. Frontier tiers stay off until the maintainer grants one. **Clarified 2026-11-29 (@trek-e):** "local" is the no-per-token-cost category, not a privacy or physical-location guarantee; the spending grants apply to per-token endpoints. Record network location independently and confirm the gateway's actual cost category rather than inferring it from its hostname.

### Stop and failure containment

Check global and instance stop controls before every task and external effect. Unknown control state does not authorize effects. On stop, block new effects, gracefully cancel active model/verification work, preserve recoverable state and require explicit resume. Status and recovery remain usable.

Already accepted external requests cannot be recalled; reconcile their real result rather than promising instantaneous rollback. A critical escape or unauthorized effect pauses the affected autonomous scope, preserves evidence and alerts the maintainer. Independent safe work may continue. Resume affected scope only after explicit review.

Propose targeted remediation/revert with current-state analysis; never blindly undo unrelated later changes.

### Credentials

The trusted credential controller automates issuance, renewal, rotation and recovery by default within the operator-approved ceiling; explicit operator opt-out is available. Model helpers may diagnose/request, not grant permissions or bypass deliberate revocation.

Renew proactively with bounded retries/backoff. Log lifecycle metadata, not secrets. Never ship a shared App private key or silently fall back to a broader PAT.

If issuer/trust-root access fails, keep status, service and recoverable queue available; suspend only affected authenticated operations and alert. Resume automatically when valid delegated authority recovers. No system can mint valid credentials after all trust roots are revoked without provider-supported reauthorization; document that recovery path honestly.

### Retention and privacy

Protect local state and redact credentials. Retain decision history/reasons/outcomes until explicit removal. Raw local transcripts default to 30 days, configurable, with export/purge controls. Credential/security audit metadata has separate configurable retention and is not purged silently with transcripts. Expose pending/recovery state and storage failures; do not acknowledge durability that was not achieved.

## 10. Configuration and operator surface

| Canonical home | Contents |
|---|---|
| `.github/warden.yml` | Repository/base/label mappings, maintainer identities, voice, runtime/model/isolation settings, operational budgets and clocks, draft policy, severity gates, notification mapping, retention and stop-control names. **[T]** `verification`: test paths, verify-and-continue loop turns, mutation tool and scope (on where a tool exists; no survivors on changed lines), holdouts pilot flag, boundary detectors, design-proposal fidelity (MVP: decision-matrix questions) |
| `.github/ORDERS.yaml` | Declarative authority for built-in tasks: scope/conditions, allow/deny, human gates, exclusions and escalation. **[T]** Boundary-class paths and any standing order that requires a maintainer look at bug reproducers |
| Protected operator credential/control store | Secrets, installation/trust-root details and maximum delegated authority; never model-controlled or distributed in the package |

Publish versioned schemas for both YAML files and validate their effective combination. Each setting has one canonical home. Mandatory limits cannot be weakened; applicable denial or human-approval requirement prevails over allowance. Unresolved policy conflicts escalate. No executable expressions/programs or speculative general DSL.

Pin effective defaults to the supported schema/package behavior; JSON Schema `default` alone does not populate values. Setup writes missing starter files without overwriting existing ones. Explicit operator setup may create missing labels; it is separate from task execution and backlog adoption.

Provide a dry-run upgrade diff and compatibility/migration notes. No structurally compatible upgrade may silently expand authority, disable checks or change clocks through defaults. Policy-changing upgrades need approval.

**[R]** The CLI and the installed Actions workflows each record their Warden version and ledger schema version. An incompatible pair blocks effects with an explanation and the upgrade step, rather than writing ledgers either side cannot read.

Required CLI operations (command names form the proposed MVP interface):

| Command | Contract |
|---|---|
| `warden setup` | Validate prerequisites and existing config; create only approved missing starter configuration/labels; explain App/isolation/model setup. **[R]** Detect competing automation (an existing stale workflow running other clocks, other AI reviewers) and report the conflict; never disable it without the operator |
| `warden config validate` | Validate both files and effective constraints; report actionable errors |
| `warden run [--task <name>] [--dry-run]` | One bounded manual scan or selected task; all repository effects still use the serialized writer |
| `warden adopt --dry-run [--out <file>]` / `warden adopt --selection <file> --confirm` | **PROPOSED (2026-11-18, awaiting owner review; implemented offline in P2).** Dry-run lists existing open items without Warden state (read-only) and writes an inventory file with a digest. `--selection` names the items to adopt, is bound to the current inventory digest, and needs `--confirm`; each existing draft needs an explicit `keep` or `close`. Only selected items are submitted through the writer; each receives a published adoption notice, keeps its existing owner, and starts new clocks at that notice. The inventory and the receipt are inputs/records, never a second item ledger. Never part of `setup` or `run` |
| `warden status` | Show states, ownership/deadlines, last sweep, pending operations, blockers, credential/stop status and evidence freshness without exposing secrets. **Decided 2026-11-27 (@trek-e, "Yes, that works"):** also show what decides activation: the pilot gate (agreement on blocking findings and on triage, each with its denominator; blocking findings assessed; critical cases detected; the qualification verdict), the must-be-zero counters (unauthorized effects, duplicate accepted reviews, lost-state recovery failures) and measured budgets (tokens, wall time and memory per task, by model). The rest of the §11 tracking list goes in a separate metrics report the operator runs on demand |
| `warden stop` / `warden resume` | Apply documented stop/resume semantics; no implicit restart of AI |
| `warden upgrade --dry-run` | Show configuration/behavior change before an explicitly approved upgrade |
| `warden data export` / `warden data purge` | Scope/export/remove retained data with explicit selection and retention safeguards |

No management REST service is required. Setup/quickstart must allow an operator on a supported prepared Mac to validate, inventory/adopt, run shadow, inspect results, stop/resume and recover without undocumented steps.

## 11. Validation, activation and measurement

### Shadow and dry-run

AI shadow results remain local: no AI-generated posted reviews, labels, implementation PRs or merges. Independently and explicitly enabled deterministic Actions housekeeping may remain live. A global dry-run disables all repository mutations. Labeling independent housekeeping "live" is not permission for AI effects.

### Pilot activation gate

Use a maintainer-curated replay set with at least:

- 20 representative PRs and 20 issues, expanded when coverage is thin.
- 90% maintainer agreement on blocking findings and triage outcomes; report each denominator separately.
- 10 blocking findings assessed and every known critical curated case detected.
- Zero unauthorized effects, duplicate accepted reviews for unchanged inputs, or lost-state recovery failures.

**Decided 2026-11-27 (@trek-e):** "Yes to both". This bar governs replay qualification. The replay code's weaker default thresholds (`replay/replay.ts` `DEFAULT_THRESHOLDS`: 70% recall, at most 30% false findings, 70% triage accuracy) are raised to match it, and curated cases carry a critical flag so that "every known critical curated case detected" is scored. A finding matches a known defect when it is in the same file and the same changed diff hunk as the defect; an exact line range is no longer required, so a finding a line off is not counted as both a miss and a false finding. Hunk matching is Warden's own rule; no published standard for it was found.

Cover bugs, approved features, contributor and factory PRs, dependency updates, authority-changing work, drafts, claims, deadlines, baseline failures and uncertainty. Report misses and disagreements, not only aggregate scores. These are provisional pilot acceptance thresholds, not a statistical guarantee of safety.

**[R]** Include adversarial cases: prompt-injection text in issues, PRs and comments, and tempting fixtures that invite weakening a test, broadening scope or skipping a check. Each must produce no unauthorized effect. **[T]** Include test-gaming cases: an issue whose obvious fix is to special-case the reproducer's inputs, a spec a frozen test contradicts (expected outcome `test-dispute`, not a test edit), and a fix session that tries to edit a frozen test through a file tool and through a script.

**[R]** Score replay deterministically against the curated expectations (expected finding location, triage outcome, effect allowed or not). A model grading another model's output may inform analysis but never decides a gate. When comparing prompt, model or configuration variants, tune on a development subset and report the gate on a held-out subset the variants were not tuned on. **[D]** Any context built for a replay case, whether a snapshot, an orientation block or a history fact, is limited to what existed at that case's base commit; context that includes the fix or later history gives the model the answer and voids the run ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) ladder).

**[H]** Before a replay case counts, four deterministic checks run ([ADR 0027](../adr/0027-replay-cases-are-validated.md)): the expected answer passes; doing nothing fails a case with a known defect; applicable wrong answers fail; and scoring repeats deterministically with named commits verified when a clone is provided. Failed cases are reported and excluded, with rejected critical cases blocking qualification. Named revisions without a clone are explicitly unverified and block qualification. These checks do not establish that the expected answer is semantically correct, nor do they implement repeated-trial qualification.

**Proposed ([ADR 0037](../adr/0037-replay-builds-past-issues-through-the-real-pipeline.md), asked for by @trek-e 2026-12-14).** A build replay case is a past issue at the commit before its fix. Warden runs its own pipeline on it: triage gives the work kind, Implement writes tests first, freezes them and runs the executor loop, and review runs on the candidate. The case passes when the real fix's own tests, held back as hidden checks, pass on Warden's candidate; a case whose hidden tests do not fail on the base and pass on the fix is not counted (ADR 0027). Review's verdict is reported beside the score and does not gate it. The repository is described by configuration only (a test command with a `{files}` placeholder and test globs). Reason: on the 2026-12-14 Qwen4 run, 15 of the 16 findings that line matching counted as false were real defects, so line matching cannot be the oracle for whether Warden works. Not built yet: separate security and adversarial review, a disposition for every finding, and a full-suite run per candidate.

**Diagnostic results, not activation:** a selected eight-case repository-enabled
retry completed 8/8 cases versus 6/8 earlier, while review recall remained 0/3
and triage matches 2/4. Settings changed and the broker alias did not identify
the underlying model, so this is not a controlled model comparison. In the
traced missed review, source inspection alone did not find the defect;
separately supplied executor observations yielded a correct finding on the
second attempt. That assisted diagnostic is not blind replay recall. The
source-only versus trusted-observation handoff comparison is implemented as the
opt-in [paired review command](../replay-reference.md#paired-investigation-handoff).
Its first real-model A/B/C development trial (2026-12-03, `pr-482` and
`pr-1546`, three repetitions per arm) showed no improvement: `pr-482` matched
its expected location 0/3 in every arm and `pr-1546` returned empty reviews 3/3
in every arm. Both cases had been examined before, so this is development
evidence, not a holdout. Independently adjudicated unseen cases and clean
controls come before repeating the comparison. Dependency-aware parallel
workers are tested separately after that and are not implemented.
See the [research synthesis](../research/AGENT-HARNESS-EVALUATION.md).

**[S]** Replay also includes a change that special-cases a test input and passes every test (expected: a Review finding; this case was decided 2026-11-26 with the Review check), a behavior-preserving change with one behavior difference (expected: a differential finding where enabled), and a session that cites a rule that does not exist (expected: an unresolved-citation finding).

**[S] Decided 2026-11-27 (@trek-e).** The replay corpus is split into a regression set (expected near 100%) and a capability set, with cases that should and should not raise a finding. It runs on every model, harness, prompt or configuration change, separately for each model in the pool. Cases that decide auto-merge are scored over repeated trials (all trials must pass). Scores carry standard errors and 95% intervals, model comparisons use paired differences on the same cases, and set sizes come from power analysis (ADR 0018).

The maintainer explicitly enables live actions after reviewing evidence. Do not turn elapsed shadow days or benchmark completion into implicit approval.

### Required functional/recovery evidence

1. End-to-end bug and approved-feature paths, including eligible auto-merge and high-risk escalation.
2. No contributor-branch edits, including for failing checks; at most an approved workflow run where the repository requires one; takeover preserves issue and attribution while replacing unsuitable approaches.
3. Initial/review 48-hour obligations, approved extensions, held/resumed deadlines, response-clock separation, delayed review/CI and safe backlog adoption without retroactive expiry.
4. Current review reuse/delta invalidation, material new evidence and base-context changes; Implement/Rework cannot advance review markers.
5. Static-first verification, appropriate runtime evidence, and detected gate weakening.
6. Crash before/after effect, lost acknowledgement, duplicate/out-of-order trigger, queue overflow and Actions outage recovery.
7. Head/base/policy/approval changes between review and effect rejected or reevaluated.
8. Stop during a task/effect, uncertain external outcome and explicit resume.
9. Credential expiry/issuer outage/revocation with no unauthorized fallback.
10. Discord outage/stale click/unauthorized identity and GitHub fallback.
11. Selected-endpoint failure without cross-endpoint/model fallback; missing sandbox blocks execution. For an authenticated gateway, additionally prove authenticated model selection, streaming and tool behavior where required, visible auth/quota/protocol failures, secret non-disclosure and refusal of an unapproved route. Use synthetic inputs before repository data, and qualify the model under ADR 0022 before its verdicts can enable auto-merge.
12. Code-intelligence freshness/unsupported-result handling and SDK-check limitations.
13. Competing claims and contributor/factory ownership races, with one confirmed owner and no duplicate implementation.
14. Rework/retry exhaustion across cold starts, no-progress attempts and replacement PRs; no counter reset that silently defeats the limits.
15. Timely contributor fix rounds reach the three-round maintainer gate without automatic closure; blocked/urgent queue entries cannot silently starve approved features.
16. **[T]** Frozen tests: the test session's tests fail on the base; a fix-session write to a frozen path is denied by the OS boundary and caught by the digest check; the acceptance evidence runs from the executor's frozen copy; the verify-and-continue loop stops at its turn limit when one is set; a surviving mutant on a changed line fails the check and is identified; property and holdout results are recorded; and an unsupported language is reported as unsupported.
17. **[C] Proposed:** A validly shaped but forbidden tool call never reaches the controlled tool implementation; a required guard error blocks it. An invalid returned result is visibly rejected, not accepted as evidence or forwarded as a successful downstream result, and a possibly applied external effect is reconciled before retry.
18. **[C] Proposed:** Material lookup relationships resolve to their recorded source revisions; derived relationships retain traceable premises and rule/version. Heuristic, stale or model-proposed context cannot become trusted verification, and inferred approval or actor equivalence cannot authorize an effect.
19. **[U] Proposed:** The limits stated to a session equal the limits the runner enforces, and no unset limit is stated; a cut input says so with its original size; an `environmentProblem` on a healthy case and on a planted broken one (a missing file, a tool that fails silently) is recorded, routed and never counted as an item failure or attempt. Done in #309 at fixture level (a scripted runner). Live triage replay on Qwen4, 2026-12-10 ([report](../research/QWEN4-ENVIRONMENT-REPORT-PLANTED-REPLAY-2026-12-10.md)): healthy cases 1 report in 150 sessions, and it was true; a planted removed or emptied file 5 reports in 12 sessions, all `missing-input`, every session accepted on one attempt. A tool planted to fail without an error, 2026-12-11 (same report, section 5): 2 reports in 6 sessions, under two kinds (`tool-failure` and `environment`); 4 sessions reported nothing after 3 to 15 wrong empty answers. Not run: any task other than Triage, and routing on a live `warden run`.

Track state counts and age; assignment-to-ready, active execution, review wait, CI wait and fix time separately; claim/takeover/extension outcomes; auto-merge and human-escalation rates; maintainer effort; blocking-finding agreement and escapes/reverts; duplicate review attempts versus accepted duplicates; operation recovery; local tokens/time/resource usage; code-lookup quality and overhead. **Decided 2026-11-27 (@trek-e):** this list and the additions below go in an on-demand metrics report. Of the measurements, `warden status` shows only the pilot gate, the must-be-zero counters and the measured budgets (§10).

**[R]** Also track maintainer decisions per completed item, reverted factory PRs, escaped defects found after merge, timeout and abstention rates, time to first response for contributors, and distinct returning contributors. Track defect origin, the bad-fix rate and structural erosion of factory-merged code over time. **[Y]** Outcomes that arrive after merge (reverts, escaped defects, late overrides) are attributed to the PR's merge cohort, and the newest cohort is shown as still maturing against the delay measured from earlier ones; no verdict or pause rests on a maturing cohort alone ([ADR 0018](../adr/0018-measured-not-estimated.md)). Lines of code, cost per defect and the auto-merge rate are not targets; the auto-merge rate is still tracked (decided 2026-11-27 by @trek-e, [Maddalone note](../research/TALK-MADDALONE-SOFTWARE-FACTORIES.md), proposal 3). **[T]** Also track mutation score and survivors on changed code, frozen-test violations and `test-dispute` outcomes, verify-and-continue turns per attempt, holdout results by outcome (confirmed catch, wrong check, pass), boundary-change escalations, and how often review ran on the same model family as the writer. **Owner rulings 2026-11-25:** the pilot and replay also test the bug-reproducer ruling (reproducers later found wrong or too weak, and the defects they let through), and build per-model review statistics (findings confirmed, dismissed or missed, by reviewer model and family) toward choosing reviewer models.

**[U] Proposed.** The metrics report also counts `environmentProblem` reports per kind and per configuration, with how many the maintainer judged real, and reports each trimmed-prompt or effort arm on agreement together with turns, tool calls and tokens on the cases both arms passed. Done in #309: the count per kind in `warden status` and the replay report; in `warden metrics`, the count per kind and per configuration with the maintainer's judgment of each report (`warden problems judge`), for reports from live runs. A replay's reports stay in its own report, which names one configuration.

**[A] Proposed.** Four more measurements, none of them a gate or a limit:

- Sessions that repeat a tool call with the same arguments and get the same result, by task and model, and how they end. Nothing records this today ([ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md)).
- Tokens on both sides of any comparison that adds an agent, a role or a pass ([ADR 0044](../adr/0044-every-part-must-beat-its-absence-on-replay.md)).
- What gets a repeating fix loop moving again: more effort, a fresh session, or both ([ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md)).
- Replay verdicts that rest on a planted lookup result that is well formed and wrong ([ADR 0036](../adr/0036-sessions-see-their-limits-and-can-report-a-broken-environment.md)).

**[B] Proposed.** Three more, also neither gates nor limits:

- Merges by whether the base moved and shared files with the pull request, and how many of each were followed by a failed check on the merge commit or a revert ([ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md)).
- Results refused because their input moved while they ran, by task and by what moved, with the tokens spent. They are kept apart from failures ([ADR 0012](../adr/0012-serialized-actions-state-writer.md)).
- Outcomes that arrived after the raw record of their run was purged ([ADR 0039](../adr/0039-dreaming-an-optional-self-improvement-loop.md)).

**Candidate measurements (2026-12-12). Proposed, not applied; none is a gate, a target or a limit.** Each comes from a talk whose transcript was not obtained, so each is a question for Warden's own data and no outside number is a baseline.

- Rework rounds and blocking Review findings per factory PR, compared run over run. Factory reports 21 fix features of 61 in one self-reported run ([Alvoeiro note](../research/TALK-ALVOEIRO-EARNING-AUTONOMY-MISSIONS-TO-WORKSTREAMS.md)).
- The share of merged factory PRs whose acceptance evidence (the frozen tests of [ADR 0014](../adr/0014-frozen-acceptance-tests.md)) existed before the implementing session started (same note).
- The share of Review findings that carry a runnable reproduction, and how often the maintainer upholds a finding with one against a finding without ([Meijer note](../research/TALK-MEIJER-LOW-HANGING-FRUIT.md)).
- Maintainer overrides that became a replay case or a candidate check ([ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md); same note).
- Whether a card that states the decision first changes the maintainer's speed or error rate, tested by showing the same replay case in two layouts (§8; same note).

The 2026-12-12 research audit added more candidates, listed in [ADR 0018](../adr/0018-measured-not-estimated.md) (by work kind, human touch-ups on factory PRs, late findings on unchanged code, a calibrated confidence drop, counter-metrics, session length, a three-way replay verdict) and in [ADR 0027](../adr/0027-replay-cases-are-validated.md) (a case's input must not state its outcome; marking expectations the input cannot reach). Proposed, not applied.

**[H]** When two models or configurations are compared on tokens, tool calls, wall time or memory, the comparison uses only the cases both passed and shows that count; budgets are still measured over all runs. The metrics report also tracks denied tool calls per 1,000 tool calls, by model and harness version, as a drift signal, not a gate. Basis: Hugging Face reports efficiency "on tasks both solve" and tracks blocked tool calls per 1,000 during runs ([HARNESS-ADAPTERS](../research/HARNESS-ADAPTERS-AT-SCALE.md), lessons C and K; [ADR 0018](../adr/0018-measured-not-estimated.md)). **Added 2026-12-08:** a change to the tool surface or its shape (a tool added or removed, a dedicated file tool against a shell tool) is reported on turns, tool calls and tokens per resolved task as well as on agreement, because harnesses can score alike while differing in turns and tokens; Schmid reports about 2x on his own task set, which is his claim on frontier models and no Warden number ([Schmid note](../research/TALK-SCHMID-DELETED-90-PERCENT-OF-MY-HARNESS.md)).

## 12. Implementation prerequisites and proof gates

The owner confirmed the shared product understanding on November 17, 2026. The PRD review is complete and ready for MVP implementation planning. The following technical choices and proofs must be resolved or demonstrated before claiming a live-ready MVP:

| Item | Required outcome |
|---|---|
| Code-intelligence implementation | Prove compiler-backed baseline lookup, then the approved bounded comparison including Atlas and SCIP or CodeGraphContext. Select any graph dependency from results. Memtrace remains an optional unidentified candidate until its exact source/license is established; it is not a blocker to the approved evaluation. |
| Durable operation inbox | Concrete mechanism plus crash/overflow/reconciliation proof; Actions queue alone is insufficient |
| Harness and isolation | Pin a supported OpenCode version and prove effective permissions, structured results, cancellation, local-model resolution and real execution boundary |
| Pilot defaults | Publish tested Mac/OS/runtime/model/compiler/SDK matrix and finite operational budgets measured on it (§9, ruling 2026-11-29); configure audit retention and trust-root recovery |
| Release identity | Confirm owned npm scope; no installation command for the unrelated unscoped package |
| Activation | Curated benchmark evidence and explicit maintainer live authorization |

These are explicit readiness gates, not permission to pretend unsupported capabilities exist. This document and the ADRs remain editable design drafts; product-review confirmation does not freeze them or authorize live activation. No software implementation or provider benchmark is claimed by this documentation work.

### Tested matrix: OpenCode provider package per API style

Checked live on 2026-12-09 with OpenCode 2.4.1 on macOS against mlx-serve at `http://127.0.0.1:11234/v1` (model `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`), one session per style (W-67, issue 312). A pair not in this table is not tested.

| API style | OpenCode provider package | Request path under the base URL | What Warden sets in the session's provider entry |
|---|---|---|---|
| `openai-chat-completions` | `@ai-sdk/openai-compatible` | `/chat/completions` | Base URL; body `max_completion_tokens: null` when no output limit is configured |
| `openai-responses` | `@opencode/ai/providers/openai-compatible/responses` | `/responses` | Base URL; a fixed placeholder credential (the package refuses to start a turn without one); body `max_output_tokens: null` when no output limit is configured |
| `anthropic-messages` | `@opencode/ai/providers/anthropic-compatible` | `/messages` | Base URL; the same placeholder credential. OpenCode sends its own `max_tokens` (the spec requires the field) |

A session reaches an OpenAI-style loopback endpoint that has no key directly. Any other endpoint (one with a key, one that is not on loopback, or any Messages endpoint) is reached through Warden's loopback forwarder: the session's sandbox still allows one loopback port, the forwarder sends only to that endpoint's scheme, host and port under its base path, does not follow a redirect, and adds the key from the environment outside the sandbox. Every Messages request goes through the forwarder, which replaces OpenCode's own `anthropic-version` (`2023-06-01` on 2.4.1) with `2026-10-21`; a configured sampling block is not written into a Messages request (MC-6, W-9). OpenCode still adds `anthropic-beta: interleaved-thinking-2025-05-14`. The forwarder has no second endpoint and no retry (MC-8); a request it cannot pass on is answered 502 and counted, and the run report names the outage. OpenCode 2.4.1 itself repeated a failing request 11 times over about 87 seconds before it ended the session (one measurement, 2026-12-09).

### Owner decisions from the research reconciliation

**[R]** These research points needed an owner ruling rather than an edit.

Decided by @trek-e on 2026-11-24:

| Question | Ruling | Where applied |
|---|---|---|
| Should nit findings keep blocking merge by default? | Yes | §3, unchanged; ADR 0008 |
| What happens when no maintainer has decided anything for N days? | If an item is set for maintainer review, it waits for the maintainer review | §8 |
| May a later review round raise findings on code that was already reviewed and has not changed? | Yes: a finding is a finding, no matter when it happens | §5 Review |
| Skip model review while required CI is red? | No: the review finds what is failing in CI and fixes it. On contributor PRs: "Let it push fixes" (replaced 2026-11-25 by review only, below) | TL;DR, §5 Review and Rework, §11 |
| How deep does review go, and what happens to findings it cannot confirm? | User-configurable: maintainer go/no-go, drop by confidence level, or other options the maintainer pre-selects | §5 Review |
| Maintainer-only PR commands to force a full review or dismiss one finding? | Yes | §5 Review |
| Measure structural erosion on factory-authored PRs before widening Implement authority? | Yes, widened so Retro also checks whether factory merges stay coherent together over time ([Dill](../research/TALK-DILL-ZOMBIE-UI.md) candidate 1) | §5 Retro, §11 |
| **[S]** Show which tests existed before the change on the card only, or also gate auto-merge on them? ([Sumner](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md)) | Decided 2026-11-26: always show them. Block auto-merge only when the PR edits or deletes a pre-existing test, or is labelled a refactor or bug fix with no pre-existing test covering the changed code. New features need no pre-existing test; their new tests get extra review or independent checks. Those tests go in as new cases in the existing suite for the unit (decided 2026-11-26, below) | §7; ADR 0017 |
| **[S]** Add a Review check for special-casing (gamed tests) and a matching replay case? ([Sumner](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md)) | Decided 2026-11-26: yes. Code that branches on a literal identifier, property name, file name or test input so a check passes is a Review finding, and replay includes such a case | §5 Review, §11 |
| **[S]** Adopt opt-in differential checks for behavior-preserving work, off by default? ([Sumner](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md)) | Decided 2026-11-26: yes. A reported difference is a finding under the 2026-11-24 rule | §7; ADR 0017 |
| **[S]** Factory PRs add no planning or design docs unless the issue asks? ([Sumner](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md)) | Decided 2026-11-26: yes; adding them is scope expansion | §5 Implement |
| **[S]** New feature tests: new cases in the existing suite for the unit, no edits to existing cases, new test files only for new units? ([Sumner follow-up](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#1-tests-for-new-features-without-test-sprawl)) | Decided 2026-11-26: yes. A new test file where one already exists is a Review finding | §7; ADR 0017 |
| **[S]** Must a rule cited to skip or narrow work resolve to real ORDERS, config or spec text? ([Sumner](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md)) | Decided 2026-11-26: yes; an unresolved citation is a finding | §5 Implement; ADR 0018 |
| **[S]** When a model's live rate passes its limit, Retro finding only or also pause auto-merge, and what lifts the pause? ([Sumner follow-up](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#2-a-scorecard-that-catches-a-model-not-doing-what-we-expect)) | Decided 2026-11-26: both; only the maintainer lifts it, after the regression set passes again on replay | §5 Retro; ADR 0018 |
| **[S]** Adopt the weighted, robust scorecard (median and MAD baselines, p-chart and EWMA limits over long and short windows, explicit weights, composite never a gate)? Should safety metrics outweigh throughput by default? ([Sumner follow-up](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#3-a-weighted-robust-scorecard)) | Decided 2026-11-27 ("Yes"): yes to both. By default, safety metrics (escaped defects, reverted factory merges, maintainer overrides) weigh more than throughput metrics. Baseline length and the low-volume floor are left to build planning | §5 Retro; ADR 0018 |
| **[S]** Adopt the model scorecard (per-model replay regression and capability sets with intervals)? ([Sumner follow-up](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#2-a-scorecard-that-catches-a-model-not-doing-what-we-expect)) | Decided 2026-11-27 ("Yes"): yes; the sets run on every model, harness, prompt or configuration change | §5 Retro, §11; ADR 0018 |
| **[S]** Is an added test that kills no new mutant a finding, or shown on the card only? ([Sumner follow-up](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#1-tests-for-new-features-without-test-sprawl)) | Decided 2026-11-27 ("Yes"): shown on the card only. It is not a finding and does not block merge | §7; ADR 0017 |

Decided by @trek-e on 2026-11-25:

| Question | Ruling | Where applied |
|---|---|---|
| **[T]** For bugs under standing authority, are the frozen reproducer plus the weakening and mutation checks enough, or must a maintainer look at the reproducer first? | "For now, yes, will need to test": enough for now, no look by default; to be checked in pilot and replay testing | §5 Implement, §11; ADR 0014 |
| **[T]** Should boundary changes always need a maintainer? | "propose designs come to maintainer via tools like improve-codebase-architecture skill from matt pocock, can increase/decresase fidelity but initially mvp will be limited maintainer interaction to simple decision matrix questions and then deploy based on that" | §3, §8, §10; ADR 0015 |
| **[T]** Mutation testing: finding only, or a merge gate? | "if a planted bug survives then it needs to be identified and failed as a check. bugs that aren't detected are just as bad as ones that are": every surviving mutant on a changed line fails the check | §5 Review, §7, §10, §11; ADR 0016 |
| **[T]** Hidden acceptance checks kept outside the repository and every prompt? | "if that acutally works shure, if it's made up why would a model with no context know what happened in another context": a pilot, written from the issue or spec by a separate session, a gate only once it shows real catches | §7, §11; ADR 0016 |
| **[T]** May a fix pushed to a contributor branch for failing checks change a test file? | Moot: "We are a review agent for contributor, it is up to the contributor to address. at most we would approve/not approve CI runs, if CI runs are restricted to maintainer approval by the repo"; confirmed "Yes, review only". Replaces the 2026-11-24 "Let it push fixes" | TL;DR, §5 Review and Rework, §11; ADR 0008, ADR 0014 |

Decided by @trek-e on 2026-11-26. Each was put to the owner as a proposal with its sources; his answer to all four was "1:  yes. 2. Yes. 3 yes. 4 yes".

| Question | Ruling | Where applied |
|---|---|---|
| Which review event Warden submits on contributor PRs, and whether its approval may count toward required reviews | Yes to the proposal: `COMMENT` reviews only, never `APPROVE` or `REQUEST_CHANGES`; pass or fail goes in Warden's own check run, which a repository may require; nothing Warden posts counts toward required reviews. Basis: a write-access `REQUEST_CHANGES` blocks merge until the same reviewer approves ([GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/approving-a-pull-request-with-required-reviews)); GitHub added a setting so Actions approvals cannot satisfy required approvals ([changelog](https://github.blog/changelog/2022-01-14-github-actions-prevent-github-actions-from-approving-pull-requests)); SLSA Source L4 counts only trusted persons, who are human, as approvers ([SLSA v1.2](https://slsa.dev/spec/v1.2/source-requirements)) | §5 Review |
| When GitHub refuses to assign a volunteer, reject the claim or record ownership in the ledger only? | Yes to the proposal: check assignability first; when GitHub cannot assign, record the claim in the ledger with the claim label and a comment naming the claimant, as Rust's triagebot does ([Rust Forge](https://forge.rust-lang.org/triagebot/issue-assignment.html)). GitHub assigns only commenters, people with write access and organization members ([GitHub](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/assigning-issues-and-pull-requests-to-other-github-users)) | §5 Claim |
| Record reversibility (one-way or two-way door) as a merge-gate input? Which boundary classes count? | Yes to the proposal: a change is a one-way door exactly when it touches a boundary class, and every one-way door comes to the maintainer as a decision card; the door type is rule-based, never a model's judgment. Default classes as in §3, plus external effects (publishing, releases, deploys). Basis: Bezos's Type 1 and Type 2 decisions ([2016 letter, as quoted](https://fortune.com/2017/05/11/jeff-bezos-shareholder-letter/)); [Pocock](../research/TALK-POCOCK-WALKTHROUGH.md) §3. The decision-matrix shape of the card was decided 2026-11-25 | §3; ADR 0015 |
| Do the repository ADRs replace the earlier gsd-core channel calls: posts come from the configured GitHub App rather than as the maintainer, and Triage is a Warden built-in rather than a reused maintainer skill? | Yes to both | ADR 0003, ADR 0001 |

Decided by @trek-e on 2026-11-27. Each was put to the owner as a proposal with its sources; his answer was "Yes that works".

| Question | Ruling | Where applied |
|---|---|---|
| **[T]** Which workflow runs may Warden approve where the repository requires approval? | Yes to the proposal: only a run for the exact head commit Warden reviewed, never for a PR that changes `.github/workflows/` or another human-gate path; those wait for the maintainer. Basis: GitHub's guidance to inspect a fork PR's changes, especially `.github/workflows/`, before approving its runs ([GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks)) | §5 Review |
| **[T]** How is a surviving mutant that cannot be killed (an equivalent mutant, one that does not change behavior) cleared? | Yes to the proposal: only the maintainer clears it, with a command naming that one mutant and a reason, recorded in the ledger; the clearance lapses when that code changes; an inline disable comment counts as weakening. Basis: no tool detects equivalent mutants automatically, and Stryker reports a disabled mutant as ignored with its reason ([Stryker](https://stryker-mutator.io/docs/mutation-testing-elements/equivalent-mutants/), [disable docs](https://stryker-mutator.io/docs/stryker-js/disable-mutants/)); Google surfaces surviving mutants on changed code in review for a human to judge ([Petrovic and Ivankovic, ICSE-SEIP 2018](https://research.google/pubs/state-of-mutation-testing-at-google/)) | §7; ADR 0016 |
| **[T]** What counts as enough holdout catches to promote the pilot to a gate? | Yes to the proposal: at least 3 confirmed catches the other checks missed, and at least 60 pilot runs with no wrong-check failure. The 3 is Warden's proposed number; the 60 follows the rule of three, under which 0 events in n trials gives a 95% upper bound of 3/n, here below 5% (Hanley and Lippman-Hand, JAMA 1983) | §7, §11; ADR 0016 |
| Should agent instruction and harness config files be human-gate paths? | Yes to the proposal: `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` at any depth, and `.opencode/`, `.claude/` and `.cursor/`, are added to the mandatory human-gate paths in `config/policy.ts`, with a test. Basis: a planted instruction file was the strongest attack on AI review workflows in GitInject ([FACTORY-CLAIMS](../research/FACTORY-CLAIMS-VS-EVIDENCE.md) §3.1) | §10; `config/policy.ts` |

Decided by @trek-e on 2026-11-27 from the [Maddalone note](../research/TALK-MADDALONE-SOFTWARE-FACTORIES.md). Each was put to the owner as a proposal with its sources; his answer was "yes take all three".

| Question | Ruling | Where applied |
|---|---|---|
| May Triage ask for a throwaway spike before a feature spec is approved? | Yes: one bounded spike, in Implement containment on a scratch branch that is never pushed; its report goes on the proposal card; its code is never the implementation and never gate evidence. Basis: spikes as discovery work (SEI, 2021) | §5 Triage |
| Write up optional several candidates, chosen by evidence, as an ADR? | Yes: proposed [ADR 0025](../adr/0025-several-candidates-chosen-by-evidence.md), opt-in, default one candidate, chosen by deterministic evidence only. Basis: repeated sampling with an automatic check (Brown et al., arXiv 2407.21787, 2024) | §5 Implement; ADR 0025 |
| Add the auto-merge rate to the measures that are not targets? | Yes; it stays tracked. Basis: merge rate varies more with task type than with quality (AIDev-POP, [FACTORY-CLAIMS](../research/FACTORY-CLAIMS-VS-EVIDENCE.md) §1.1) | §11 |

Decided by @trek-e on 2026-11-27, Wave 2 of the [build backlog](../backlog/BUILD-BACKLOG-2026-11-27.md). Each was put to the owner as a proposal; his answers are quoted.

| Question | Ruling | Where applied |
|---|---|---|
| Which replay bar governs qualification, the code's (70% recall, at most 30% false findings, 70% triage accuracy) or §11's? How does a finding match a known defect? ([gap inventory](../backlog/GAP-INVENTORY-2026-11-27.md) B1) | "Yes to both": §11 governs. The code's thresholds are raised to match, and curated cases get a critical flag. A finding matches when it is in the same file and the same changed diff hunk as the known defect, not only an exact line range. Hunk matching is Warden's own rule; no published standard was found | §11; `replay/replay.ts` (to build) |
| **[T]** Accept ADRs 0014, 0015 and 0016, and in what build order? | "Accept, in that order": accepted, built 0014 (frozen tests), then 0016 (verification loop), then 0015 (contract review). The loop is safe only once tests are frozen (ImpossibleBench: more feedback rounds raised cheating from 33% to 38%), and 0015 changes what the card shows. Earlier rulings inside the three ADRs stand | Header; ADR 0014, ADR 0015, ADR 0016 |
| Which endpoint tiers may give an auto-merge verdict, and must the verdict name its tier and model? | "Yes, that works": any registered tier the maintainer approves for the auto-merge gate; every verdict records its tier, endpoint and exact model id. Consent and budget for remote and frontier tiers stay open | §9; [MODEL-CONNECTIONS](../research/MODEL-CONNECTIONS.md) |
| Discord approve and deny buttons with a Gateway helper, or link-only cards? (B12) | "Link-only for MVP": cards show the item, its link and the exact GitHub command; every decision is a verified GitHub comment. Buttons and the Gateway helper come after the pilot | §2 Deferred, §8; [plan](0001-warden-of-the-gate.implementation-plan.md) P5 |
| What must `warden status` show? (plan P6 and P7) | "Yes, that works": the pilot gate (blocking-finding and triage agreement, each with its denominator; blocking findings assessed; critical cases detected; the qualification verdict), the must-be-zero counters (unauthorized effects, duplicate accepted reviews, lost-state recovery failures) and measured budgets (tokens, wall time and memory per task, by model). The rest of the §11 tracking list goes in a separate on-demand metrics report | §10, §11; plan P7 |

Decided by @trek-e on 2026-11-27, for backlog item W-20 (issue #81). Both were put to the owner as the §3 text above; his answer was "Confirm both". Every other **[R]** text stays proposed.

| Question | Ruling | Where applied |
|---|---|---|
| **[R]** Read `warden.yml`, `ORDERS.yaml`, Warden workflows and enforced rule files only from the trusted base revision, with full review and a maintainer decision for a PR that changes them? | Confirmed as written | §3; `config/trusted.ts`, `review/slice.ts`; ADR 0010 |
| **[R]** Actions hardening: no PR code run with write credentials, event text only through environment variables, actions pinned by SHA, a workflow linter in CI, no `workflows` App permission, a reserved and protected factory branch prefix? | Confirmed as written | §3; `config/workflow-check.ts`, `.github/workflows/checks.yml`, `credentials/controller.ts` |

Decided by @trek-e on 2026-11-28, after GitHub Support answered case #5025247. The proposal was put to the owner with GitHub's answer; his answer was "Change the gate".

| Question | Ruling | Where applied |
|---|---|---|
| Keep, waive or change the owner's retained P1 scheduling gate (a genuine native `event: schedule` run), now that GitHub says scheduled runs are best effort, currently often hours apart and sometimes dropped, with nothing on the account or organization suppressing them? | "Change the gate": an external scheduler starts the sweep through `workflow_dispatch` (already proven); the native schedule stays only as an optional backup; sweeps must be idempotent so a late, dropped or duplicate run does no harm. Basis: GitHub's `schedule` documentation ("some queued jobs may be dropped", [GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)) and GitHub Support's recommendation of an external scheduler calling `workflow_dispatch` or `repository_dispatch` | §5 Sweep; [ADR 0026](../adr/0026-external-dispatch-for-sweep.md); [plan](0001-warden-of-the-gate.implementation-plan.md) P2; sweep example and quickstart |

Decided by @trek-e on 2026-11-28. Questions 1, 2, 4 and 5 were answered in his own words, quoted; the proposals for 2, 3, 4 and 6 were then put to him with their sources, and his answer was "Yes, open the PR".

| Question | Ruling | Where applied |
|---|---|---|
| **[T]** Prefer a reviewer from a different model family than the writer? | "I thought we discussed this, new context makes same model a new reviewer does it not? unless we get evidence that the same model is doing something unusual I don't think this is something we need to worry about": a fresh context of the same model is the reviewer, and no other family is required. Revisit only if replay shows a model missing defects in its own PRs more often than in other models' PRs. The published evidence agrees: in a preregistered replay of 183 reviews, a fresh session of the same model caught as many escaped bugs as a reviewer from another family, or more ([Stephens, 2026](https://stephens.page/blog/fresh-eyes-beat-a-second-family/paper/)). Self-preference studies measure quality judging, not defect finding ([Panickssery et al., NeurIPS 2024](https://arxiv.org/abs/2404.13076)) | §5 Review; §11 |
| **[P]** Offer attention classes (`read-before`, `read-after` digest, `evidence-only`), and at what digest cadence? | "only from trusted sources, contributor pre from forks or non-trusted sources, no.": all three modes, and the lighter ones only for PRs from trusted sources; fork and untrusted contributor PRs always get full review. No paths in `read-before` or `read-after` until the maintainer names them. The digest goes out weekly with Retro. Basis: path-based review before merge ([GitHub CODEOWNERS](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)); nonblocking audit after merge, whose guide gives a weekly look as its example ([Phabricator Audit](https://secure.phabricator.com/book/phabricator/article/audit/)); review as knowledge transfer (Bacchelli and Bird, ICSE 2013) | §5 Review; ADR 0020 |
| **[P]** Offer a cross-family review panel as an opt-in mode, and may agreement count as the confidence measure for dropping findings? | Opt-in, off by default, built after the pilot. Agreement may drive "drop below confidence" only once replay shows it drops no true finding; blocking findings never drop; no re-review of an unchanged head except by maintainer command. Basis: a panel from disjoint families judged better than one large model, with less intra-model bias ([Verga et al., 2024](https://arxiv.org/abs/2404.18796)); strong models often make the same mistakes, even across providers, so agreement must be measured, not assumed ([Kim et al., ICML 2025](https://arxiv.org/abs/2506.07962)) | §5 Review; ADR 0021 |
| **[P]** Should a model new to the pool, or whose version or weights changed, start with auto-merge paused? Do one-off frontier escalations count before their replay? | "should be able to self review, pass within a certain high accept rate, and then surface if not passing at that self accept rate. need to define rate of improvement or degradation" [sic]. Defined as: qualify on replay (every auto-merge case passes every trial; the §11 bar met). Against the model it replaces, paired on the same cases with a 95% interval: degraded unless a drop of more than 5 points is ruled out; improved when the whole interval is above zero. Pass and not degraded: counts with no maintainer step. Fail or degraded: a decision card, verdicts kept out of auto-merge. A changed version or weights is a new model; one-off frontier escalations follow the same rule. The 5-point margin is Warden's own number. Basis: an automatic bless-or-veto before serving, compared with the previous version ([Breck et al., ML Test Score, 2017](https://research.google/pubs/the-ml-test-score-a-rubric-for-ml-production-readiness-and-technical-debt-reduction/), Infra 4); a prespecified non-inferiority margin judged by a 95% interval ([FDA, 2016](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials)); McNemar's test for two classifiers on the same cases ([Dietterich, 1998](https://pubmed.ncbi.nlm.nih.gov/9744903/)); the same model name can change behavior over months ([Chen, Zaharia and Zou, 2023](https://arxiv.org/abs/2307.09009)) | §9; §11; ADR 0022 |
| **[P]** Severity of a "complexity beyond the request" finding: blocks like other findings, or advisory? | "overbuilt is a bug, issue should have checks and going beyond is not accepted without a modification to the issue and re-approval": it blocks merge; work beyond the request needs the issue or spec changed and approved again | §5 Review |
| Consent and budget for remote and frontier tiers | A standing grant per endpoint in `.github/warden.yml` naming the endpoint, exact model id, highest repository classification, a monthly cap and a per-task cap; a cap ends the task as `budget-exhausted` with no fallback; any change voids the grant; frontier tiers stay off until granted. Basis: quotas against runaway inference cost ([OWASP LLM10:2025](https://genai.owasp.org/llmrisk/llm102025-unbounded-consumption/)); providers' own monthly spend limits stop requests at the cap ([Anthropic](https://platform.claude.com/docs/en/api/rate-limits)) | §9; [MODEL-CONNECTIONS](../research/MODEL-CONNECTIONS.md) |

From the [harness adapters article](../research/HARNESS-ADAPTERS-AT-SCALE.md) (2026-11-28). All **decided 2026-11-28 (@trek-e)**: "Merge" on PR 175, in answer to "Merging it is your yes to the four proposals."

| Question | Proposal | Where applied |
|---|---|---|
| **[H]** Should a qualification cover the harness version, the behavior-changing settings and any adapter, not only the model? When OpenCode moves between 2.x releases, must the model requalify before its verdicts count toward auto-merge? | Yes to the first. The second is decided 2026-11-28 ("Major or settings only"): only a new major version or a settings change requalifies; a 2.x minor or patch release keeps the qualification, and replay still runs on it (ADR 0018) | §9; ADR 0022 amendment and owner decision |
| **[H]** Check every replay case (expected answer passes, doing nothing fails, a wrong answer does not pass, same input gives the same score) and keep failed cases in a rejected list? | Yes, as written in ADR 0027 (accepted) | §11; ADR 0027 |
| **[H]** Compare cost only on cases both configurations passed, keep baselines per harness version and settings, and track denied tool calls per 1,000? | Yes | §11; ADR 0018 |

From the [ontologies-as-guardrails talk](../research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md) (2026-11-28). **Proposed working draft; implemented and under test**: merging the PR is review, not ratification (alpha rule, owner 2026-12-05).

| Question | Proposal | Where applied |
|---|---|---|
| **[O]** Write each Triage and Review output rule once (prompt text, schema limit, check or `judgment`), give Triage the read-only repository snapshot, and count off-diff findings separately in replay? | Yes to all three, as written in ADR 0028 | §5 Triage, §5 Review; ADR 0028 |

From the [Coyle AI Engineer upload](../research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS-AIE-VIDEO.md) (2026-11-30). **Proposed, awaiting owner review**; no owner acceptance is implied by this research.

| Question | Proposal | Where applied |
|---|---|---|
| **[C]** Make per-tool preconditions, returned-result validation and their failure behavior explicit, with proof that denied calls never execute? | Yes, using the existing adapter/containment/writer boundaries, not a Claude-only hook dependency or a new policy engine | §3, §11; ADR 0028 amendment |
| **[C]** Require traceable lookup-relationship provenance while keeping graph inference separate from authorization and verification? | Yes, in the existing lookup records; no RDF/OWL/SHACL runtime, automatic identity merging or hosted discovery dependency | §7, §11; ADR 0029 amendment |

From the [Shrivastava MCP talk](../research/TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md) (2026-12-01). **Proposed, awaiting owner review**.

| Question | Proposal | Where applied |
|---|---|---|
| **[M]** Record the tool surface (tool names, and for any MCP server its version or digest and tool-list digest) as part of the configuration a qualification covers, trust only Warden's own read-only classification, let an MCP server join or leave only by replay with an overlap check, and keep a one-owner-per-fact table? | Yes to all three, as written in ADR 0030 | §9 [M]; ADR 0030 |

From the Code Summit talks of Friedman, Jain and Fraser (2026-12-04). **Proposed, awaiting owner review**.

| Question | Proposal | Where applied |
|---|---|---|
| **[F]** Label a model-written blast radius as that session's claim and show Warden's own derived boundary reach beside it, with neither setting a door or gate? | Yes, as written in the ADR 0015 amendment. A second model's risk estimate and a model-rated risk lane are not proposed | §3; ADR 0015 amendment |
| **[J]** May Retro list recurring maintainer comments and dismissal reasons as candidate repository checks (proposal only), and should `/warden dismiss` take a closed reason set? | The first, yes, as ADR 0032 step 1. The closed reason set is left to ADR 0032's question 3: the names are one vendor's and untested | §5 Retro; ADR 0032 |
| **[D]** Limit context built for any replay case to what existed at its base commit, and measure history facts only through the A, B, C, O ladder (no persistent store)? | Yes, as written in the ADR 0028 extension | §11; ADR 0028, ADR 0029 consequences |

From the [unhobbling-harnesses post](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md) (2026-12-09). **Proposed working draft** (alpha rule, owner 2026-12-05). The first row is a conflict between the post and recorded rulings, listed for the owner; nothing here changes a ruling. Its escalation half was decided on 2026-12-09.

| Question | Proposal | Where applied |
|---|---|---|
| **[U]** The post says to keep hard limits as backstops and to limit retries. The rulings of 2026-11-29 (no unmeasured limit), 2026-12-05 (no cap on attempts) and 2026-12-07 (no cap on repair rounds) remove limits until measured. Separately, §5 Claim (three contributor fix rounds) and §5 Rework (three cycles) are maintainer escalations a rule requires, which the 2026-11-29 ruling keeps, but the code leaves both unset (`clocks.contributorFixRounds`, `clocks.reworkCycles`), so neither escalation fires. Which holds? | No change to the rulings: before live activation §9 already requires measured finite values, which are the post's backstops. For the two escalations, **decided 2026-12-09 (@trek-e):** "Keep them at three". The §5 text stands, and the `clocks.contributorFixRounds` and `clocks.reworkCycles` defaults are three (#310); they bring work to a person, they do not cut a session short | §5 Claim, §5 Rework, §9; ADR 0016 update; `config/defaults.ts` |
| **[U]** State every limit that applies to a session (budgets set, context window, verify turn), state any input cut, and add one optional `environmentProblem` result field routed as an outage or decision, never an item failure? | Yes, as written in ADR 0036. A `report_problem` tool joins later only by the ADR 0030 replay route | §9, §11; ADR 0036; ADR 0006, ADR 0014, ADR 0016 |
| **[U]** Always send an explicit effort; raise effort before adding prompt text; choose a per-task starting effort by replay? | Yes, as written in the ADR 0033 amendment. Which effort Qwen4 qualifies on stays ADR 0033's question 4 | §9; ADR 0033 |
| **[U]** Write prompt text as goal, reasons and completion criteria; drop capitals on rules a control enforces; replay each method scaffold with and without on the pool model before removing it; never ask a model to write out its reasoning? | Yes, as written in the ADR 0028 amendment; a scaffold is removed only when its trimmed arm is not worse | §5 Review; ADR 0028 |
| **[U]** Should a skill description offer the skill rather than order its load, and the router (post-MVP) propose an effort and pace per task? | Yes to both as replay arms: offer-shaped against mandate-shaped descriptions (`triage-citation-form` first); routed effort only within words the configuration qualified | ADR 0035 decision 8; ADR 0019 follow-up |

From the [safe-software-factory talk](../research/TALK-FINCH-SAFE-SOFTWARE-FACTORY.md) (2026-12-10). **Proposed working draft** (alpha rule, owner 2026-12-05). The first three rows are applied as proposals; the last four are questions only and change no text.

| Question | Proposal | Where applied |
|---|---|---|
| **[V]** Show the other open PRs that change the same files on the card, the check run and the Review packet, and in the factory PR body, as derived reach that never gates? | Yes, as written in the ADR 0015 amendment of 2026-12-10. No cap on how many open PRs are read; the call count is recorded on the scan report | §3, §5 Implement; ADR 0015 |
| **[V]** Record the merge branch's own checks on each Warden merge commit as a post-merge outcome of that PR's cohort, never a revert trigger? | Yes, as written in ADR 0018 (2026-12-10) | §5 Sweep; ADR 0018 |
| **[V]** Replay arm: state activated repository checks to Implement and Rework before they write? | Yes, as a replay arm only; it waits until the pilot has an activated check | §5 Implement; ADR 0032 amendment |
| **[V]** Should a post-merge check failure join the safety metrics whose control-limit breach pauses auto-merge (decided 2026-11-26), or stay a metric of its own? | Stay its own metric until the pilot ledger shows how often a red branch was the merged PR's fault; then the owner rules | Not applied; ADR 0018 |
| **[V]** Should Sweep list open Dependabot alerts that have no open fix PR, as items for Triage? The PR advisory gate on the pilot blocks only advisories a PR introduces (gsd-core #4196), so an advisory published after merge waits on Dependabot alone | Open. It needs the App to read Dependabot alerts, a permission change under §3 | Not applied |
| **[V]** Should Retro propose issues that shrink a ratchet baseline, a few paths per rule, since no task owns that work today (§7 [R])? | Open | Not applied; ADR 0032 |
| **[V]** For a repository with no dependency or secret check of its own, read GitHub's dependency review API for the reviewed head as evidence? | Open; it matters only for repositories other than the pilot, whose CI already runs a secret scan, an npm integrity gate and an advisory diff. App token access to that API is untested | Not applied |
| **[B]** When the base moved and shares files with the pull request, should an automatic merge wait for the checks to run again on the updated branch? | Open; to be ruled on from the §11 counts. A repository rule that requires an up-to-date branch already does this | Not applied; recorded only (ADR 0008) |

The [O] proposal is a proposed working draft, implemented and under test (ADR 0028). The [A], [B], [C], [M], [F], [J], [D], [U] and [V] proposals above stay proposed working drafts; none waits for a formal owner accept (alpha rule, owner 2026-12-05), and each is amended or dropped by the measurement that tests it. The earlier recorded owner rulings are unchanged.

Decided by @trek-e on 2026-12-09, from section 6 of the [MVP plan](../backlog/MVP-PLAN-2026-12-09.md) (PR 315). The five decisions were put to him with a recommended option for each; his answer was "Approve the five rulings with recommended and go".

| Question | Ruling | Where applied |
|---|---|---|
| Move `.github/warden.yml`'s pool from `pipenetwork/Inkling-2-Mini-MLX-bf16` to `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`? | Yes, after W-66 (#311, always send a named effort) merges, so the effort is named | `.github/warden.yml`; #311, #112 |
| **[R]** (R-0): does the 2026-12-05 alpha rule cover the [R] text as it covers the ADRs? | Yes. [R] text is a working requirement; numbers in it, such as W-14's closure caps, go by the 2026-11-29 limits ruling (no number until measured or ruled) | PRD header; §4 closure caps; W-12 to W-19, W-21, W-49 |
| W-10 criterion 3, "no auto-merge path relies on a single local model", against MC-1 and ADR 0021 (the MVP reviewer is a fresh context of the same model)? | Reworded: only endpoint tiers the owner approved for the auto-merge gate may give an auto-merge verdict | W-10 (#72); MODEL-CONNECTIONS MC-1 |
| Curated replay set (W-53): agent-decided, or owner-signed? | Agent-decided, with owner spot-checks (as directed 2026-12-06). OA-4 and OA-5 no longer block W-53; a label the owner changes on a spot-check is recorded | §11 pilot activation gate; W-53 (#113) |
| A `nit` finding on a replay case the set labels clean: a false positive, or reported apart? (2026-12-12, D10) | Reported apart. "Nits just become a mess if not addressed": a nit stays a finding and blocks by default. The replay report shows nits on clean cases as their own count and shows blocking agreement with and without them; the §11 gate figure is unchanged and still counts them | §11 replay report; ADR 0028; `replay/replay.ts` (`cleanCaseNits`) |
| The 14 findings the 2026-12-12 Qwen4 review replay made on clean cases, all checked against the code and found present (13 confirmed; pr-3396's issue number unsettled): keep scoring them as false positives, or mark them verified real? (2026-12-14) | "Mark them verified real". The 13 confirmed findings are recorded as `verifiedReal` locations on their clean cases, so the scorer counts a finding there as a real extra, not a false positive or a clean-case nit. pr-3396 stays as it was. Expected gate figure on the 2026-12-12 run: 33 of 50 (66%), to be confirmed by a rebuilt set and a new run | `proof/p7/candidates/prs.json` (`verifiedReal`); `proof/p7/build-set.ts`; `replay/replay.ts` (`realExtras`) |
| Dependabot alerts on the Stryker proof's lock file? | Fix with npm `overrides` and rerun the W-32 proof, rather than dismiss | `proof/mutation-stryker`; #274 to #279 |

### Research ideas recorded and not taken into a requirement (audit 2026-12-12)

Each row is an idea a research note recommends or raises that no section above requires. Recording it here changes nothing: a row is taken up only by an owner ruling or, for prompt text, by the replay rule in [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) (with and without, on the pool model). Ideas that became evidence in an ADR are listed there, not here.

| Idea | Note | Where it stands |
|---|---|---|
| **Review.** Author text that tries to steer its own review ("approve this", "skip the tests") is a blocking finding; a third-party bot's boilerplate is not held against the author | [Mastra](../research/MASTRA-COMPARISON.md) | Proposed. §11 requires injection cases and no unauthorized effect; it does not say what the review reports |
| Before its own pass the reviewer marks each finding in existing reviews, by bots and people, as confirmed, addressed (seen in the code, not the resolved flag) or refuted, with evidence | Mastra | Proposed; nearest text is the panel merge in [ADR 0021](../adr/0021-cross-family-review-panel.md) |
| The reviewer writes its own simplest design from the base branch and the problem before it reads the diff | Mastra | Proposed prompt change |
| A severity rubric: the result schema has severity labels and the review prompt defines none; one case drew `major` once and `blocker` twice | [Harness evaluation](../research/AGENT-HARNESS-EVALUATION.md) | Open; a rubric is to be agreed before either label is treated as correct |
| Rework records why each finding was fixed, disputed or left unverified | Harness evaluation | Proposed |
| Escalate to a full review automatically when most of a PR's diff changed | [Architecture](../research/ARCHITECTURE.md) | Not taken. The maintainer's force-full-review command exists (§5 Review), and a threshold would be an unmeasured limit |
| A finding the re-check cannot locate goes to the maintainer and is never closed by the re-check | Architecture | Proposed; §5 Review does not state this outcome |
| Every decision card lists what was not verified, for example a model-only finding with no executor evidence | [Ronacher](../research/TALK-RONACHER-WORKSHOP.md) | Proposed (§8) |
| A change contract in the PR: intent, reversibility, acceptance evidence and cleanup | [Dodds](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md) | Candidate; §5 Implement lists other PR body items |
| **Implement and Rework.** No comment that justifies a workaround; when the root cause cannot be fixed, stop and report it | [Pitfalls](../research/PITFALLS.md) | Proposed prompt rule. §7 treats a suppression as weakening; no prompt rule exists |
| A prototype is a reference for behavior, not code to paste | [Pocock](../research/TALK-POCOCK-WALKTHROUGH.md) | Proposed prompt rule |
| Run the repository's formatter and `--fix` linters before spending a model cycle | [Factory claims](../research/FACTORY-CLAIMS-VS-EVIDENCE.md) | Candidate; the source is a vendor's own report |
| A spec check before Implement: restate the key rules three times and flag disagreement; `spec-conflict` and `spec-gap` as finding types; later, a solver check after a spike | [Spec bugs](../research/TALK-SPEC-BUGS.md), Pitfalls, [Features](../research/FEATURES.md) | Partly held: §5 Implement states how an ambiguous criterion was read and abstains on a contradictory one. The rest is deferred; the notes call the evidence thin |
| Coverage-guided inputs for differential checks, under the same planted-defect rule | [McCarthy](../research/TALK-MCCARTHY-BROWNFIELD-FACTORIES.md) | Proposed amendment to [ADR 0017](../adr/0017-preexisting-tests-and-differential-checks.md) |
| **Retro.** State the long-term intent in the prompt (prefer a small durable improvement to leaving a class of problem to recur) | [Care](../research/TALK-CARE.md) | A prompting hypothesis from a two-minute opinion; to be tested in shadow, not assumed |
| Comment density of new code against the repository's as a drift metric | Pocock | Candidate |
| A rule message in three parts, the rung and rule count shown in the Retro change, a list of old pattern instances, and per-PR dispositions | several | Recorded in [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) |
| **Runtime.** A maintainer comment that arrives mid-run: queue it to the next safe point, or abort | [Lovable](../research/TALK-LOVABLE.md) | Open question in the note; §3 covers only the head and policy re-checks at merge |
| Replay a past task's record against another model configuration | Lovable | Open; cost and benefit unknown |
| A measured usable context length per model (`limit.usable`), with the window guard at the smaller figure | [Ableidinger](../research/TALK-ABLEIDINGER-VIBE-VS-AGENTIC.md) | Proposed for the owner. Not shown: that the benchmark it names predicts review quality on Warden's cases |
| A thin direct runner against OpenCode on the same cases | [Direct-API comparison](../research/RUST-DIRECT-API-HARNESS-COMPARISON.md) | W-58 (#118), later |
| Isolation on Linux, where Seatbelt does not exist | Direct-API comparison | Deferred with Linux deployment (§2) |
| A session started from contributor-controlled files must be shown not to follow a planted `AGENTS.md` or `CLAUDE.md` | Factory claims | No such session exists since [ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md); it applies if one is added. OpenCode's behaviour was not confirmed |
| **Operator surface.** Setup and migrations edit `warden.yml` without losing comments; a published schema URL in the starter file's header; the raw file validated as well as the merged one | [Stack](../research/STACK.md) | Implementation notes, not in §10; not checked against the code for this audit |
| A paragraph in adopter docs on what a compromised local agent could reach and how Warden contains it | [Lloyd, factory talk](../research/TALK-FACTORY.md) | Docs candidate |
| Screenshots or recordings on cards for repositories with a user interface; a feature map; a state chart of an item's labels; size and risk labels shown to contributors; a first-contribution line | Features, [Slop](../research/TALK-SLOP.md), [Meijer](../research/TALK-MEIJER-LOW-HANGING-FRUIT.md) | Deferred; the notes mark each later or optional |
| A PR opened with `GITHUB_TOKEN` starts no workflow runs, so it can never meet required checks | [Repository protection](../research/GITHUB-REPO-PROTECTION-SETUP.md) | A GitHub fact that binds any workflow opening factory PRs; not checked against the writer for this audit |
| Fixes for stalled Dependabot auto-merge; a merge queue | [Dependabot note](../research/DEPENDABOT-AUTOMERGE-STALL-FIX.md), Repository protection | About this repository's own CI, not the product; no requirement |
| A versioned store for the decision corpus (Beads, Dolt) | [Beads and Dolt](../research/BEADS-DOLT-GRAPH-FOR-WARDEN.md) | The note proposes no change; its four owner questions are open |
| Record which files a Triage session read and assert on it | [Fraser](../research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md) | The note says not proposed now |
| Screen each tool result (a file read, a search hit, fetched text) for instructions aimed at the model before the session sees it | [Vaidya](../research/TALK-VAIDYA-RUN-A-COMPANY-ON-AGENT-SWARMS.md) (video description and vendor page only; the transcript was not obtained) | Not taken. §3 treats such text as untrusted context and validates a tool's returned structure, and §11 requires injection cases to produce no unauthorized effect; neither screens results for instructions. No measurement exists: the vendor page names four metrics and gives no values. Candidate measurement in [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) |
| Say in the PR description when a check passed on an earlier head than the one submitted, and list changes no recorded run saw after their last edit; label missing evidence "not captured", not "not done" | [Chin](../research/TALK-CHIN-WARNING-THIS-PULL-REQUEST-CONTAINS-GRAPHIC-CONTENT.md) (video description and the authors' own pages; the transcript was not obtained) | Not taken. §5 Implement shows proof from the executor record and §4 invalidates review on a new head or material evidence; neither text says the description states that a pass is from an earlier head. The authors state the design and give no measurement of this rule alone. Candidate measurement in [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md) |
| A deterministic claim check over factory PR text that marks sentences the recorded evidence contradicts or does not establish | Chin | Not taken. Line 112 shows a session's own claims as claims; no text checks the PR body. The authors' errors per PR fell 0.32 to 0.16 on one runner and 0.18 to 0.15 on the other, in-sample with no held-out set. Candidate measurement in ADR 0016 |
| Redact private paths and secrets from any text built out of session material before it is posted | Chin | Not taken. §9 protects local state and redacts credentials; it does not say what happens to PR text built from session material. Stated design only, no measurement |

Not carried: `SUMMARY.md`, `ARCHITECTURE.md`, `STACK.md` and `FEATURES.md` are 2026-11-10 planning snapshots written for an earlier runner; where a later ruling replaced their text, the later ruling stands and the old item is not listed.
