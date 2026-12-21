# Two first-class targets: every feature runs solo on one machine, and enterprise on Azure

- **Status:** Proposed working draft (2026-12-19). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-19
- **Asked for by:** @trek-e, 2026-12-19: "i want everything feature wise to be useable solo mode but not require expensive azure work, a local embedding model or local model could be used with a nvidia game card or mac m series processor"; Azure and enterprise stay a first-class target; Switchyard "Built into Warden".
- **Builds on:** [ADR 0004](0004-local-first-open-harness-runtime.md), [ADR 0007](0007-local-first-model-pool.md), [ADR 0019](0019-decision-model-router.md), [ADR 0022](0022-new-model-starts-paused.md)

## Decision

1. **Two targets, neither cut down.** Solo: one machine with an NVIDIA gaming card or an Apple M-series Mac, Docker Compose, local models and embedding models, or a frontier model if wanted. Enterprise: Azure Kubernetes Service, Azure Container Apps or Instances, Microsoft Foundry, the enterprise's own inference on Kubernetes, Entra for identity.
2. **A feature isn't done until it runs solo.** The enterprise path is a scale-up and a first-class target, never a requirement for solo.
3. **Models go through the endpoint registry** in both targets. Solo runtimes: Ollama and llama.cpp (MIT), MLX LM on Apple silicon (MIT), vLLM on NVIDIA (Apache-2.0). Each run records the model and version used.
4. **Switchyard is built into Warden** (NVIDIA NeMo Switchyard, Apache-2.0, embedded as a library; its standalone server is demo-only) and routes within the approved pool in both targets. It routes work and never authorizes it (ADR 0019). A new model still starts paused (ADR 0022).
5. **Learning which model is enough** runs in both targets as replays against the installed models, proposing pool changes that a person approves. Fine-tuning: small models with LoRA on one machine (MLX LM, PEFT with TRL or Unsloth); large models only on a cluster.
6. **Builds run one throwaway container per run** in both targets, on Docker Hardened Images (Debian, amd64 and arm64).
7. **Apple projects build on a Mac runner** (added 2026-12-21, from Apple's *Agentic coding practice* Episode 5): Xcode's MCP server in its background mode on a Mac, the person's own Mac in solo setups or a pool of Macs for teams, giving the builder live diagnostics, previews, snippets and build caching. Any automatic approval on that runner stays inside the factory's roles.

## What can't fully run on one machine

Fine-tuning large models; Microsoft Teams and Entra (they need a Microsoft tenant, so solo uses Discord and GitHub identity); throughput.

## Consequences

ADR 0007's endpoint list widens to the runtimes above; its rule of no silent fallback stands.
