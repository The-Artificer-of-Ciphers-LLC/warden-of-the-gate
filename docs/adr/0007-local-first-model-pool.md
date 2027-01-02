# Approved model endpoints: mlx-serve and an explicit LiteLLM gateway option, never silent fallback

- **Status:** Draft
- **Date:** 2026-11-16
- **Decided by:** @trek-e

## Context

The original constraint was "no API-key calls" (a subscription agent). The open-harness pivot makes local models the default, which strengthens the intent: routine work costs electricity, not tokens. The owner will have access to remote high-end models for heavy tasks; the risk is silent drift into unbudgeted per-token spend.

## Decision

- The model pool uses the approved provider-neutral endpoint design in [MODEL-CONNECTIONS](../research/MODEL-CONNECTIONS.md). mlx-serve remains the development/test service; a LiteLLM gateway is an explicitly selected alternative using the documented OpenAI Chat Completions interface, not a silent fallback.
- Each entry names its API style, API root, credential reference, exact model, confirmed limits/capabilities, repository classification ceiling and cost category. Under the owner's 2026-11-29 ruling, "local" means no per-token cost, not on-Mac execution or privacy. Record physical/network routing separately; gateway pricing and backend location are not inferred.
- Per-token endpoints require the approved standing grant, monthly and per-task caps. Unknown cost does not become an unlimited free grant. A model must pass endpoint capability checks and the ADR 0022 qualification before its verdicts can enable auto-merge.
- Preflight the actual resolved endpoint/provider/model, not only defaults. Reject unapproved routing or substitution, preserve pending work and report service failure. OpenAI-compatible API syntax does not imply use of OpenAI's hosted service. Never fail over between mlx-serve and the gateway implicitly.
- An orchestrator/worker split (a strong model used lightly to plan, route and verify; local models do the token-heavy work) is v1.x, gated by benchmark replay of Warden's own past tasks.
  - *Evidence (2026-12-09, [unhobbling note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md)).* Anthropic reports mandatory delegation and fixed sub-agent roles cost more for no gain on frontier Claude, and recommends offering delegation rather than mandating it; Cognition found a fast sub-frontier model not good enough to lead. Both support keeping the split optional and gated by replay.

## Implementation status and LiteLLM gateway option (2026-11-30)

*Update 2026-12-29:* the text below is the state of 2026-11-30. Since 2026-12-09 a registered endpoint that is remote or needs a key runs through the loopback forwarder (W-67). [ADR 0040](0040-solo-on-local-hardware-and-enterprise-on-azure.md) adds more runtimes; each joins as a registered endpoint, never through OpenCode's own discovering providers.

The current runner registers the provider `mlx-serve` and denies OpenCode's built-in `lmstudio` and `ollama` providers. It still rejects non-loopback routes, does not authenticate its model-list preflight, and isolates its OpenCode configuration/environment from VS Code. Selecting a gateway model in Copilot Chat therefore does not connect Warden to it. Do not remove those checks or relabel a forwarding proxy as local to claim support.

The [LiteLLM gateway connection research](../research/LITELLM-INFERENCE-PROVIDER.md) specifies the planned alternative: an operator-configured API root such as `https://inference.example.com/v1`, bearer-key reference, exact gateway model and confirmed limits. Runtime support requires the approved endpoint registry, authenticated transport, secret isolation and proven constrained egress. This document records the plan, not completed implementation or a live gateway proof. The LM Studio notes below remain historical feasibility evidence, not the current provider choice.

## Consequences

- One harness can use either approved connection without tying workflow logic to a hosting product.
- Local resource management (VRAM/context) remains a scheduling dimension for mlx-serve; the gateway additionally requires confirmed capacity, rate/quota behavior and cost policy. Model context limits are required for both, not guessed from a setup example.
- Gateway capability and quality are unverified until tested. Existing MLX and historical LM Studio results do not transfer to a different endpoint/model.
- Observed on a live gateway in one synthetic call ([LiteLLM note](../research/LITELLM-INFERENCE-PROVIDER.md)): reported completion usage was 180 tokens against a requested `max_completion_tokens` of 64. Output-cap enforcement is therefore not proven, and no spending limit rests on it until that is investigated. The note's acceptance checks also say MLX-only sampling fields (`top_k`, `min_p`, `repetition_penalty`) are not forwarded to a gateway and an unsupported request field fails visibly.
- Candidates from the direct-API comparison, not applied ([note](../research/RUST-DIRECT-API-HARNESS-COMPARISON.md)): record the response's `model` and `x-litellm-model-id`, since the id Warden sends is a gateway alias; turn gateway fallbacks off (`disable_fallbacks`); report 422 `budget_exceeded` and 429 as distinct quota outcomes.

## Amendment (2027-01-01, proposed): a cap counts everything the provider charges for

The standing grant names a monthly cap and a per-task cap. Nothing counts against them yet, and their unit was left open on 2026-12-09 (issue #69, "Skip W-8 caps for now"). When it is taken up:

- **The unit is money,** from the endpoint's own price for each kind of token. A cap in tokens can't work, because one kind can cost 40 times another: on Claude Opus 5.6 a one-hour cache write is $8 per million tokens and a cache read $0.20 ([Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), read 2027-01-01). One loop's cost was 90% cache writes ([research note](../research/TALK-SEWELL-HIDDEN-COST-OF-AGENT-LOOPS.md)).
- **The registry entry carries those prices,** with the date they were read, and for how long a cache write is kept. What an endpoint itself reports as the charge comes before Warden's own sum.
- **A kind with no price or no count makes the cost unknown.** Unknown is never read as zero, as this ADR already says of pricing.
- An endpoint with no per-token charge needs none of this. The same counts there show how much of the prompt the server had to compute again.

Which unit is the owner's question (PRD §12).

## P0 proof record (2026-11-18, `PROOF-runtime`)

> Historical record. The proofs below ran against LM Studio, which Warden no longer uses (owner, 2026-11-28). Where this record names LM Studio, it describes the proof environment, not the current provider or a current runner check. The current runtime is mlx-serve; see the Decision above.

Evidence: [`proof/p0-runtime`](../../proof/p0-runtime/README.md) (`results/runtime.json`, sections C and E).

- **Pool member proven:** LM Studio (loopback `127.0.0.1:1235`) serving `qwen3.8-27b` (MLX 4-bit, 32 k context as loaded, 16.1 GB) on a 128 GiB Apple-silicon Mac. One model is proven; the pool is not benchmarked (P3/v1.x).
- **"Local" means a loopback literal endpoint, checked on the harness's resolved configuration**, with, in the proof only, the loaded model's LM Studio device equal to `Local` (LM Studio could otherwise list models served from another machine; the runner never performed that device check). Hosted, LAN, mDNS-name, lookalike (`127.0.0.1.evil.example`, `localhost.evil.example`) and userinfo (`http://127.0.0.1@evil.example`) hosts are rejected.
- **Defaults are not policy.** The harness ships a hosted provider enabled by default and contacts hosted hosts at start-up and on selection; it also silently substitutes another available model when the configured default is unavailable. Both are neutralised by the hardening set and the expected-pool-member check in ADR 0004/0006; without the preflight a "configured-local" setup can resolve elsewhere.
- **No hosted request when local is unavailable:** with a dead local endpoint and the hosted provider denied, zero outbound requests of any kind were observed (egress recorded by a refusing proxy; nothing was forwarded) and no output was produced. The unhardened harness (positive control) does attempt hosted contact, so the recorder is shown to work.
- **Resource scheduling facts for the runner's batch preflight:** harness RSS ≈ 412 MB; model 16.1 GB; one 4 k-prompt structured review ≈ 40–55 s including reasoning on this model; prompt larger than the configured context ends in a recorded `compaction.failed` after ~20 s rather than hanging. Thinking models spend reasoning tokens outside `limit.output`.
