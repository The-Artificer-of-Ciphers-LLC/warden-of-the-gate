# Decision-model router at the front end: routes work, never authorizes it

- **Status:** Proposed (post-MVP; numbered after ADRs 0014-0018 proposed in open PRs #47 and #48)
- **Date:** 2026-11-25
- **Decided by:** pending @trek-e
- **Research:** [Closing the Agentic Loop](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md)

## Context

The owner asked whether a Jev-style decision model could serve as Warden's front end. Such models return a probability for each typed option in one forward pass, in well under a second. The evidence ([DECISION-MODEL-ROUTER.md](../research/DECISION-MODEL-ROUTER.md)) shows they match strong judges where a verdict can be read off the text, trail by 13-28 points where it must be derived (code, math, logic), are swayed by polished wrong answers and injected notes, and do not notice stale inputs. PRD §3 and ADR 0008 already forbid model confidence as merge authority. ADR 0007 defers an orchestrator/worker split to v1.x behind benchmark replay.

## Decision

- **Role:** an optional router that proposes routing intents only: PR kind, review depth and tier, reviewer selection, contributor-reply intent for clocks, and an ordering of findings. All go through the serialized writer as proposals, like Triage.
- **Never:** approve, block, merge, skip a required review, drop a finding, judge correctness or risk, or act as a security filter. A router outage or low confidence falls back to the default full review path.
- **Connection:** the preferred implementation reads option probabilities through standard Chat Completions `logprobs`/`top_logprobs` on an approved endpoint. Non-standard decision APIs (hosted Jev `/v1/systemone`, vLLM `/v1/decide`) are not part of the design.
- **Provenance:** each routing decision records endpoint, model and pinned version, options asked in both orders, and the averaged probabilities.
- **Thresholds:** set per decision type by a lower confidence bound from at least 100 labelled PRs, re-validated when the model, version or prompt changes.
- **Rollout:** shadow mode on benchmark replay first; live only after an owner decision and a passing injection test.

## Consequences

- Preflight gains a conformance probe for `logprobs`/`top_logprobs` on any endpoint used as a router; Anthropic Messages endpoints cannot serve as routers.
- No change to merge gates, review requirements or the PRD.
- Adds a labelled-routing corpus to the replay work.
- Open: whether the gain (fewer heavy-review passes, better clock decisions) justifies the labelling effort at Warden's PR volume.

## Proposed follow-up (2026-12-04): deterministic workflow steps

The [Dodds talk](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md) suggests using code to determine the next workflow step where possible. Consider testable state transitions for CI and review waits and effect reconciliation, while retaining the existing prohibition on a router authorizing effects or waiving gates. This is a proposal, not an implemented deployment workflow.

## Proposed follow-up (2026-12-09): effort and pace as routed outputs

Anthropic's harness guidance (Dec 2026, [unhobbling note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md)) says to set effort per task and to tell the model whether to finish quickly or use the resources it has, rather than adding instructions. Warden already uses effort, not prompt text, when the [loop monitor](../../packages/warden/src/implement/loop-monitor.ts) sees a loop (ADR 0033). The router may propose, among its routing intents, a starting effort word from the model's closed set and a pace (`quick` or `thorough`) for a task, under the same rules as its other outputs: a proposal, measured on replay against a fixed effort before it is used, recorded in provenance, never a gate. A different effort is a different configuration under ADR 0022, so a routed effort is used only within words that configuration has qualified. This adds no limit. Proposal only.

## Amendment (2026-12-29, proposed): Switchyard is the router

On 2026-12-19 the owner chose NVIDIA NeMo Switchyard, built into Warden ([ADR 0040](0040-solo-on-local-hardware-and-enterprise-on-azure.md)). Choosing the model for a request is its job. What stays here is the limit on what any router may decide, the shadow run before use, and the rule that Warden's code applies a proposal, only to models qualified for that task. No measurement of Switchyard exists yet and no research note covers it. The 100 labelled pull requests above are a planning figure and not a measured one.
