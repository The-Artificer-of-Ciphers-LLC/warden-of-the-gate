# Two first-class targets: every feature runs solo on one machine, and enterprise on Azure

- **Status:** Proposed working draft (2026-12-19). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-19
- **Asked for by:** @trek-e, 2026-12-19: "i want everything feature wise to be useable solo mode but not require expensive azure work, a local embedding model or local model could be used with a nvidia game card or mac m series processor"; Azure and enterprise stay a first-class target; Switchyard "Built into Warden".
- **Builds on:** [ADR 0004](0004-local-first-open-harness-runtime.md), [ADR 0007](0007-local-first-model-pool.md), [ADR 0019](0019-decision-model-router.md), [ADR 0022](0022-new-model-starts-paused.md)

## Decision

1. **Two targets, neither cut down.** Solo: one machine with an NVIDIA gaming card or an Apple M-series Mac, Docker Compose, local models and embedding models, or a frontier model if wanted. Enterprise: Azure Kubernetes Service, Azure Container Apps or Instances, Microsoft Foundry, the enterprise's own inference on Kubernetes, Entra for identity.
2. **A feature isn't done until it runs solo.** The enterprise path is a scale-up and a first-class target, never a requirement for solo.
3. **Models go through the endpoint registry** in both targets. Solo runtimes: mlx-serve (the one in use), Ollama and llama.cpp (MIT), MLX LM on Apple silicon (MIT), vLLM on NVIDIA (Apache-2.0). Each run records the model and version used.
4. **Switchyard is built into Warden** (NVIDIA NeMo Switchyard, Apache-2.0, embedded as a library; its standalone server is demo-only) and routes within the approved pool in both targets. It proposes a model for a request and never authorizes anything (ADR 0019); Warden's code applies the choice, only to models qualified for that task, and records it. A new model still starts paused (ADR 0022).
5. **Learning which model is enough** runs in both targets as replays against the installed models, proposing pool changes that a person approves. Fine-tuning: small models with LoRA on one machine (MLX LM, PEFT with TRL or Unsloth); large models only on a cluster.
6. **Builds run one throwaway container per run** in both targets, on Docker Hardened Images (Debian, amd64 and arm64), except Apple projects (item 7), which a Linux container cannot build. Until the container backend exists, Seatbelt is the boundary ([ADR 0004](0004-local-first-open-harness-runtime.md)). When it comes is asked in PRD §12.
7. **Apple projects build on a Mac runner** (added 2026-12-21, from Apple's *Agentic coding practice* Episode 5): Xcode's MCP server in its background mode on a Mac, the person's own Mac in solo setups or a pool of Macs for teams, a candidate to give the builder live diagnostics, previews, snippets and build caching. It joins like any MCP server, by a replay with and without it ([ADR 0030](0030-tool-surface-is-configuration-mcp-joins-by-replay.md)). Its builds run outside the session's sandbox, so this runner needs its own boundary before it builds code from others; none is chosen. Any automatic approval on that runner stays inside the factory's roles.
8. **Disk space is part of the design** (proposed 2026-12-29; the owner raised it on 2026-12-27 for a 512 GB machine): one shared base image, packages shared read-only between containers, clean-up by Warden after every run, and a check of free space before a run starts. No number until it is measured.
9. **Code proves the environment before a model session starts** (proposed 2026-12-30, [research note](../research/PODCAST-AI-THAT-WORKS-2026-12-30.md)). A repository's set-up is declared: base image, runtime versions, the set-up command and any service the tests need. Before a session, Warden builds it, runs one test known to pass and one known to fail, and records a failure as an environment failure and never as an attempt. Practitioners on three sessions call this the hard part of an agent platform; none gives a figure. Measure: sessions that do not complete, or that report an `environmentProblem` ([ADR 0036](0036-sessions-see-their-limits-and-can-report-a-broken-environment.md)), with and without the check.

## What can't fully run on one machine

Fine-tuning large models; Microsoft Teams and Entra (they need a Microsoft tenant, so solo uses Discord and GitHub identity); throughput.

## Consequences

ADR 0007's endpoint list widens to the runtimes above; its rule of no silent fallback stands.
