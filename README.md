# The Warden of the Gate: docs (draft)

A self-maintaining GitHub software factory that reviews and merges PRs, fixes bugs, builds approved features/enhancements, and learns from maintainer decisions.

Current implementation status and continuation instructions: [November 18 handoff](docs/handoff/2026-11-18-handoff.md). The P1 scheduling gate was changed on 2026-11-28 after GitHub Support answered case #5025247: an external scheduler starts the sweep through `workflow_dispatch`, and GitHub's native schedule is only an optional backup ([ADR 0026](docs/adr/0026-external-dispatch-for-sweep.md)).

Start with the [consolidated PRD](docs/prd/0001-warden-of-the-gate.md) and [glossary](GLOSSARY.md). The MVP is one repository per instance, manually triggered local AI on a Mac with OpenCode, plus deterministic GitHub Actions housekeeping and serialized effects. Operational configuration and standing authority are separate.

## Workflow prototype

Download [the single-file workflow prototype](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/blob/415f762b6e6db1b702c5a78b2be186c40be46193/docs/prd/0001-warden-of-the-gate.prototype.html) and open the saved HTML in a browser; GitHub displays the source, not a hosted application. No installation or server is needed. It is throwaway, in-memory code, not the MVP implementation or a proposed production dashboard. Guided tabs and free play exercise the factory loop, feature approval, contributor deadlines/holds/takeover, review reuse, correction limits, approval expiry, and uncertain merge recovery.

The prototype has no GitHub/model/network access and resets on refresh. Its visible scope notes distinguish simulated outcomes from unproven integration behavior. After user walkthroughs validate or reject the model, capture the verdict and prototype on a throwaway branch before promoting any validated logic; do not treat the shell as production UI.

On November 17, 2026, the owner provisionally accepted the workflow: "looks good for now, not seeing anything I don't like". The prototype and verdict are captured on [`prototype/workflow-2026-11-17`](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/tree/prototype/workflow-2026-11-17), separate from `main`. This accepts the demonstrated workflow direction, not production readiness or live activation. No implementation issue is assigned yet; attach that branch reference when one is created.

The [proposed MVP implementation plan](docs/prd/0001-warden-of-the-gate.implementation-plan.md) sequences eight gated phases from capability proofs through the complete factory and explicit pilot activation. Its [coverage trace](docs/prd/0001-warden-of-the-gate.implementation-trace.json) assigns requirements and operator surfaces to delivery phases; planning coverage does not establish implementation correctness.

## Design documents

All PRDs and ADRs below are **editable working drafts**. Historical research is evidence, not current product scope; where it conflicts, use the consolidated PRD and current draft ADRs.

| File | Title | Status |
|---|---|---|
| [PRD 0001](docs/prd/0001-warden-of-the-gate.md) | End-to-end factory MVP | Draft |
| [ADR 0001](docs/adr/0001-builtin-triage-task.md) | Triage is a factory built-in | Draft |
| [ADR 0002](docs/adr/0002-stale-clocks.md) | Response and delivery clocks | Draft |
| [ADR 0003](docs/adr/0003-contributor-facing-voice.md) | Attributable GitHub App voice | Draft |
| [ADR 0004](docs/adr/0004-local-first-open-harness-runtime.md) | Manual open-harness runtime with approved inference endpoints | Draft |
| [ADR 0005](docs/adr/0005-releasable-and-configurable-per-repo.md) | Scoped package and per-repository configuration | Draft |
| [ADR 0006](docs/adr/0006-agentrunner-adapter-seam.md) | Harness adapter and independent validation | Draft |
| [ADR 0007](docs/adr/0007-local-first-model-pool.md) | mlx-serve and an explicit LiteLLM gateway option, no silent fallback | Draft |
| [ADR 0008](docs/adr/0008-tiered-autonomy-and-merge-gates.md) | Risk, evidence and merge authority | Draft |
| [ADR 0009](docs/adr/0009-factory-product-boundary.md) | Product workflows versus isolated verification | Draft |
| [ADR 0010](docs/adr/0010-yaml-business-rules.md) | Declarative standing orders | Draft |
| [ADR 0011](docs/adr/0011-credential-controller.md) | Bounded credential continuity | Draft |
| [ADR 0012](docs/adr/0012-serialized-actions-state-writer.md) | Canonical ledgers and serialized Actions writer | Draft |
| [ADR 0013](docs/adr/0013-code-lookup.md) | Reviewer code lookup: prefetched, compiler-backed context pack | Draft (measured worse than no pack, 2026-11-28) |
| [ADR 0014](docs/adr/0014-frozen-acceptance-tests.md) | Frozen acceptance tests, written first in their own session | Accepted |
| [ADR 0015](docs/adr/0015-contract-review-human-gate.md) | Contract review as the human gate; boundary changes as proposed designs; reviewer independence | Accepted |
| [ADR 0016](docs/adr/0016-verification-loop-and-test-quality-evidence.md) | Bounded verification loop and test-quality evidence | Accepted |
| [ADR 0017](docs/adr/0017-preexisting-tests-and-differential-checks.md) | Evidence from tests that predate the change; opt-in differential checks | Decided (one detail Proposed) |
| [ADR 0018](docs/adr/0018-measured-not-estimated.md) | Measured, not estimated: weighted robust scorecards, untrusted self-assessment | Partly decided |
| [ADR 0019](docs/adr/0019-decision-model-router.md) | Decision-model router: routes work, never authorizes it | Proposed (post-MVP) |
| [ADR 0020](docs/adr/0020-review-attention-and-maintainer-understanding.md) | Review attention classes: the maintainer chooses what they keep reading | Accepted, amended (2026-11-28) |
| [ADR 0021](docs/adr/0021-cross-family-review-panel.md) | Optional cross-family review panel, bounded rounds | Accepted, post-pilot (2026-11-28) |
| [ADR 0022](docs/adr/0022-new-model-starts-paused.md) | A model new to the pool qualifies itself on replay | Accepted, amended twice (2026-11-28) |
| [ADR 0023](docs/adr/0023-promise-checks.md) | Promise checks: per-repository, base against candidate | Proposed (adopted in principle) |
| [ADR 0024](docs/adr/0024-behavior-effect-at-triage.md) | Record a change's intended behavior effect at Triage | Proposed (facet adopted) |
| [ADR 0025](docs/adr/0025-several-candidates-chosen-by-evidence.md) | Several fix candidates, chosen by deterministic evidence | Proposed (opt-in adopted) |
| [ADR 0026](docs/adr/0026-external-dispatch-for-sweep.md) | An outside scheduler starts the sweep through `workflow_dispatch`; the native schedule is only a backup | Accepted |
| [ADR 0027](docs/adr/0027-replay-cases-are-validated.md) | Replay cases are checked before they count | Accepted |
| [ADR 0028](docs/adr/0028-output-rules-written-once-and-checked.md) | Output rules are written once, and each is checked or marked as judgment; Triage gets the repository it judges | Proposed |
| [ADR 0029](docs/adr/0029-graph-lookup-for-triage-review-implement.md) | A read-only graph lookup serves Triage, Review and Implement, and must beat the ADR 0013 pack on replay | Proposed |
| [ADR 0030](docs/adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md) | Tool surface provenance and replay for MCP candidates | Draft |
| [ADR 0032](docs/adr/0032-repeated-review-comments-become-owned-checks.md) | Repeated review comments become owned repository checks, promoted to deterministic only by agreement | Open |
| [ADR 0033](docs/adr/0033-per-model-interaction-profile.md) | Per-model interaction profile: how each approved model is addressed, recorded in provenance | Open |
| [ADR 0034](docs/adr/0034-every-ai-function-gets-the-tools-it-needs.md) | Every AI-facing function gets the tools, MCP servers and skills it needs; replay matches live | Decided |
| [ADR 0035](docs/adr/0035-skills-are-trusted-base-guidance-loaded-by-task.md) | Skills are guidance read from the trusted base, assigned to a task by name, and judged by replay | Open |

There is no ADR 0031: the number is unused (a gap between 0030 and 0032), whether it was reserved for something is unknown. Statuses are those in each ADR's status line. Under the alpha rule (owner, 2026-12-05) "Proposed" means a working draft that is implemented and under test where built; no ADR waits for a formal accept, and the ADRs marked Accepted are unchanged.

Branch protection on `main` requires these checks (`.github/rulesets/main-protection.json`): `Linux (Node 26)`, `Linux (Node 26.0.0)`, `macOS 27 (full test suite, Seatbelt)`, `Markdown links (local files)`, `Workflow audit (zizmor)` and `Analyze (javascript-typescript)`.

## Research

- [PRD best-practice checks](docs/research/PRD-BEST-PRACTICES.md): verified platform constraints, credentials, approvals, state, quality and agentic turnaround guidance.
- [Decision-model router (Jev)](docs/research/DECISION-MODEL-ROUTER.md): whether a fast one-pass decision model fits as Warden's front end; router only, never a merge judge; basis for proposed [ADR 0019](docs/adr/0019-decision-model-router.md).
- [Mastra comparison](docs/research/MASTRA-COMPARISON.md): Mastra's agent framework and its Mastra Factory set against Warden's design; skip as a dependency (open-core licence with enterprise code in the core package, telemetry on by default, automatic model fallback), borrow two review rules and the eval verdict shape.
- [Code-intelligence options](docs/research/CODE-INTELLIGENCE-OPTIONS.md): Omnigraph, GSD Atlas, SCIP, CodeGraphContext and alternatives; existing capabilities versus SDK-enforcement roadmap, plus a bounded evaluation proposal.
- [Correction ladder](docs/research/FRAMEWORK-CORRECTIONS.md): design/static-first quality rationale; older rollout/autonomy recommendations are historical.
- [Vibe vs. agentic coding talk (Ableidinger)](docs/research/TALK-ABLEIDINGER-VIBE-VS-AGENTIC.md): IBM Technology explainer set against Warden; mostly confirms its controls, keeps the reproducer-first rule for bug fixes, and proposes a measured usable context length per model alongside the window guard.
- [Agent-written-code talk (Sumner)](docs/research/TALK-SUMNER-AGENT-WRITTEN-CODE.md): tests that predate the change, differential checks, special-casing and run-over-run measurement; basis for proposed [ADR 0017](docs/adr/0017-preexisting-tests-and-differential-checks.md) and [ADR 0018](docs/adr/0018-measured-not-estimated.md).
- [Pi creators live stream](docs/research/TALK-PI-CREATORS-LIVE.md): how Pi's maintainers decide what to read and trust; basis for proposed [ADR 0020](docs/adr/0020-review-attention-and-maintainer-understanding.md) (attention classes), [ADR 0021](docs/adr/0021-cross-family-review-panel.md) (cross-family review panel) and [ADR 0022](docs/adr/0022-new-model-starts-paused.md) (new models start paused).
- [McCarthy brownfield factories talk](docs/research/TALK-MCCARTHY-BROWNFIELD-FACTORIES.md): promises beyond features, preserve versus change, and coverage-guided inputs; basis for proposed [ADR 0023](docs/adr/0023-promise-checks.md) (per-repository promise checks) and [ADR 0024](docs/adr/0024-behavior-effect-at-triage.md) (preserve, change or fix, recorded at Triage).
- [Dependabot auto-merge stall](docs/research/DEPENDABOT-AUTOMERGE-STALL-FIX.md): why behind-but-clean Dependabot PRs stall under the strict required-checks policy, which documented cause applies here, and ranked fixes (rebase-comment workflow, merge queue with a GitHub App token, update-branch, loose policy).
- [TypeScript 7 migration](docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md): how the lookup tier, the review context pack and the P0 lookup proof run on the 7.0.2 API (`typescript/unstable/sync`). The note covers synthesized tsconfigs for programs built from options, definitions and implementations rebuilt from the checker, and `bundler` resolution in place of the removed `node10`. It measures every difference against 6.0.3 and calls each better, equal or worse.
- [Maddalone software factories talk](docs/research/TALK-MADDALONE-SOFTWARE-FACTORIES.md): Joe Maddalone and Rob West on why the factory metaphor misleads; mostly confirms Warden's design, disagrees on duplication, and is the basis for the Triage spike, proposed [ADR 0025](docs/adr/0025-several-candidates-chosen-by-evidence.md) (several candidates chosen by evidence) and the auto-merge rate as a non-target.
- [Harness adapters article (Hugging Face)](docs/research/HARNESS-ADAPTERS-AT-SCALE.md): per-harness RL adapters and how the authors checked their benchmark; basis for [ADR 0027](docs/adr/0027-replay-cases-are-validated.md) (replay cases checked before they count), an amendment to [ADR 0022](docs/adr/0022-new-model-starts-paused.md) (a qualification covers the harness and settings) and a cost rule in [ADR 0018](docs/adr/0018-measured-not-estimated.md).
- [Coyle ontologies-as-guardrails talk](docs/research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md): rules checked outside the model, every hand-off a contract, each rule written once; maps the 2026-11-28 replay misses to what guardrails can and cannot fix, and is the basis for proposed [ADR 0028](docs/adr/0028-output-rules-written-once-and-checked.md).
- [Coyle AI Engineer upload, caption analysis](docs/research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS-AIE-VIDEO.md): complete available English captions read, with primary-source checks on hook timing, graph inference and provenance; proposed tool-boundary and relationship-provenance amendments to ADRs 0028 and 0029, without adding an ontology runtime.
- [Open Knowledge Format backend evaluation](docs/research/OKF-BACKEND-EVALUATION.md): keep the MVP's existing state and recovery stores; OKF is a possible read-only decision-knowledge export, not a database or authority protocol, and needs a real consumer and measured benefit before adoption.
- [LiteLLM inference-provider option](docs/research/LITELLM-INFERENCE-PROVIDER.md): OpenAI-compatible gateway alongside mlx-serve, VS Code versus standalone OpenCode setup, URL/auth mapping, current Warden integration blockers and required capability/containment checks; no live support claimed.
- [Replay agreement causes](docs/research/REPLAY-AGREEMENT-CAUSES-2026-11-28.md): why Qwen 2bpw and Inkling bf16 score almost the same on replay; scoring artefacts, diff-only context, line counting, sampling settings, whole-result rejection and triage inputs, ranked fixes, and a sourced code-graph comparison (codegraph, gsd-atlas, SCIP and others) behind proposed [ADR 0029](docs/adr/0029-graph-lookup-for-triage-review-implement.md).
- [Fraser data-team-context talk](docs/research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md): Fivetran's CEO on giving agents a maintained map of the data instead of open exploration; mostly confirms Warden's context design, and adds one measurement variant to [ADR 0028](docs/adr/0028-output-rules-written-once-and-checked.md) (Triage orientation block).
- [Shrivastava MCP talk](docs/research/TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md): Netflix on connectors that disagree and the evals that catch it; finds that the tool surface is not part of what a qualification covers, and is the basis for proposed [ADR 0030](docs/adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md).
- [MCP candidates for Warden](docs/research/MCP-CANDIDATES-FOR-WARDEN.md): ranked evaluation shortlist (nothing adopted) of MCP servers by task, with security under ADR 0004, 0006 and 0011 and how each is judged by replay.
- [Cefalu and Horthy Work Streams workshop](docs/research/TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md): Factory's model-orchestrator, many-agent design set against Warden's serial, capped one; supports the one-open-PR cap and static-rules-first Retro, corrects three of its claims against Factory's own docs and repos, and changes no PRD or ADR.
- [Friedman "Should This Merge?" talk](docs/research/TALK-FRIEDMAN-SHOULD-THIS-MERGE.md): Qodo's CEO on a separate merge-risk estimate and three approval lanes; mostly confirms Warden's design, flags that the PR card's blast radius is self-reported by the Implement session (proposed amendment to [ADR 0015](docs/adr/0015-contract-review-human-gate.md)).
- [Jain "Fighting Slop" talk](docs/research/TALK-JAIN-FIGHTING-SLOP.md): Aviator's CEO on turning repeated review comments into owned, checkable rules; mostly confirms Warden's review design, and proposes one new ADR ([ADR 0032](docs/adr/0032-repeated-review-comments-become-owned-checks.md)); outcome numbers are one vendor team's own.
- [Kumar coding-agent-harness workshop](docs/research/TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md): IBM's Tejas Kumar building a harness from a bare loop; confirms Warden's runner, budget and fresh-session design, and flags that the talk's "29% to 85%" phases claim is a forecast and its fixed caps conflict with the owner's measured-limits rule. No decision changes.
- [Kephart eve harness talk](docs/research/TALK-KEPHART-BUILD-YOUR-OWN-AGENT-HARNESS-EVE.md): Vercel's eve framework; corroborates tools, skills and MCP joining by evals, adds skill-loading evidence to [ADR 0034](docs/adr/0034-every-ai-function-gets-the-tools-it-needs.md) and [ADR 0030](docs/adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md); its channels, per-user auth and hosting do not apply.
- [Lawrence (Apple) agentic coding practice, episode 1](docs/research/TALK-LAWRENCE-APPLE-AGENTIC-CODING-PRACTICE-EPISODE-1.md): Xcode's composable agents, MCP servers, skills and plug-ins checked against Apple's docs; adds a second skill shape as evidence in [ADR 0034](docs/adr/0034-every-ai-function-gets-the-tools-it-needs.md); its interactive-IDE advice does not apply to unattended sessions.
- [Mahdid "Agent Shapes" talk](docs/research/TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md): a survey of 2026 agent patterns checked against the papers it cites; confirms Warden's fresh-session, frozen-test and serial design, and adds one proposed amendment to [ADR 0018](docs/adr/0018-measured-not-estimated.md) (outcomes that arrive after merge are attributed to the merge cohort).
- [Dey "Judgement Is the Last Job" talk](docs/research/TALK-DEY-JUDGEMENT-IS-THE-LAST-JOB.md): Google DeepMind's Ishaan Dey on building Antigravity and keeping human judgement; Antigravity's swarm and plugins confirmed in Google's docs, outcome claims unverified; no decision change proposed.
- [Beads and Dolt graph for Warden](docs/research/BEADS-DOLT-GRAPH-FOR-WARDEN.md): what Beads and Dolt are today, and four possible uses (ledger, decision and replay data, codebase graph, owner tooling) weighed against the serialized writer, retention and injection rules; no ADR, one optional owner-side trial.
- [Qwen4 interaction profile](docs/research/QWEN4-INTERACTION-PROFILE.md): how Qwen4-35B-A3B on mlx-serve is addressed (effort words, default high, XML tools, grammar-constrained json_schema Warden does not use, sampling), and that the repo has no per-model profile; [ADR 0033](docs/adr/0033-per-model-interaction-profile.md) open.
- [Qwen4 baseline replay](docs/research/QWEN4-BASELINE-REPLAY-2026-12-05.md): WP-9 step 1, the full 64-case replay on Qwen4 with the current runner: blocking-finding agreement 28 of 79, triage 17 of 32, 10 of 14 known defects found; measurement only, not qualified.
- [Rust direct-API harness comparison](docs/research/RUST-DIRECT-API-HARNESS-COMPARISON.md): comparison only, not a change; what OpenCode gives Warden versus what a direct-call runner (TypeScript seam adapter, Rust sidecar or full Rust) must implement for mlx-serve, LiteLLM and Foundry, with verified API facts per backend, options A-D, risks, and the smallest replay experiment to decide.
- [Dodds "Closing the Agentic Loop" talk](docs/research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md): good PR, independent verification and blast-radius limits as an earned autonomy ladder; its deterministic next-action loop and tiered merge risk match Warden's existing rules, so no decision changes. Preliminary review; no transcript copy saved.

The owner confirmed the shared MVP product understanding on November 17, 2026; the PRD review is complete and ready for implementation planning. Its final section names the remaining technical choices and capability proofs. No implementation, local-model benchmark or live activation is claimed by this documentation.

Source: owner decisions and primary-source research through November 17, 2026.
