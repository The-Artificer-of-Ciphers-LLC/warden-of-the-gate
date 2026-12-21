# Performance is measured, never judged by reading code; tools report and the person's intent decides

- **Status:** Proposed working draft (2026-12-21). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-21
- **Asked for by:** @trek-e, 2026-12-21, for Apple's *Agentic coding practice* Episode 4, "Performance is the feature".
- **Research:** [Apple, Agentic coding practice Episodes 3 to 5](../research/TALK-APPLE-AGENTIC-CODING-PRACTICE-EPISODES-3-5.md)
- **Builds on:** [ADR 0018](0018-measured-not-estimated.md), [ADR 0039](0039-dreaming-an-optional-self-improvement-loop.md), [ADR 0041](0041-the-judge-takes-delegated-decisions.md)

## Decision

1. **Profile early and often.** Where a repository declares performance budgets, the builder measures them during the build and Warden's review checks the measurement, on real hardware where the platform allows (for Apple projects, a device or the Mac runner). Budgets are OKF Attested Computation concepts, so the measurement command is sanctioned and recorded.
2. **A measured regression is a finding.** Reading code is never evidence about its performance.
3. **Tools report; intent comes from a person.** Analysis tools and specialist skills find and explain. Whether to fix now, offer options or file an issue is decided by the person, or by a judge delegation that covers that kind of finding.
4. **Two output forms.** Tool output has a readable form for people and a plain, token-efficient form for agents.

## Consequences

These measure the application being built. Warden's own success measures stay free of time (owner, 2026-12-19).
