# Performance is measured, never judged by reading code; tools report and the person's intent decides

- **Status:** Proposed working draft (2026-12-21). Alpha: edited in place, no acceptance gate.
- **Amended:** 2026-12-23 (owner: "my 'no decisions without measurements' applies to this"). Item 2 now says what a measured regression is and no longer makes one a finding. Item 1 sets no limit in advance.
- **Date:** 2026-12-21
- **Asked for by:** @trek-e, 2026-12-21, for Apple's *Agentic coding practice* Episode 4, "Performance is the feature".
- **Research:** [Apple, Agentic coding practice Episodes 3 to 5](../research/TALK-APPLE-AGENTIC-CODING-PRACTICE-EPISODES-3-5.md)
- **Builds on:** [ADR 0018](0018-measured-not-estimated.md), [ADR 0023](0023-promise-checks.md) (base against candidate), [ADR 0039](0039-dreaming-an-optional-self-improvement-loop.md), [ADR 0041](0041-the-judge-takes-delegated-decisions.md)

## Decision

1. **Profile early and often.** Where a repository declares performance budgets, the builder may measure them while it works, and the trusted executor takes the measurement that counts ([ADR 0023](0023-promise-checks.md); the builder never grades itself, ADR 0038), on real hardware where the platform allows (for Apple projects, a device or the Mac runner). Where budgets are written is not decided (`.github/warden.yml`, `.github/ORDERS.yaml` or OKF, #122 and PRD §12); this item first named OKF Attested Computation concepts, a part of OKF that was unfinished when it was evaluated. The measurement command is read from the trusted base and recorded. A budget starts as a measurement to record, with no limit; a limit is added only from recorded results.
2. **A regression is measured, never argued.** Reading code is never evidence about its performance. A measured regression is what [ADR 0023](0023-promise-checks.md) defines: worse than the base by more than the base differs from itself, on the same machine. It is recorded and shown on the card. It is not a finding and does not block merge. Whether one should block is the owner's decision once there are recorded results.
3. **Tools report; intent comes from a person.** Analysis tools and specialist skills find and explain. Whether to fix now, offer options or file an issue is decided by the person, or by a judge delegation that covers that kind of result.
4. **Two output forms.** Tool output has a readable form for people and a plain, token-efficient form for agents.

## Consequences

These measure the application being built, not how long Warden takes. Warden's own success measures stay free of time (owner, 2026-12-19).
