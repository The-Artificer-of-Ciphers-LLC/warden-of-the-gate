# Every task is framed with what, what not, why and a done condition a check can confirm; changes stay reviewable and rework restarts fresh

- **Status:** Proposed working draft (2026-12-21). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-21
- **Asked for by:** @trek-e, 2026-12-21: "research and update pre and ADRs based on apples recommendation", for Apple's *Agentic coding practice* Episodes 3 and 5.
- **Research:** [Apple, Agentic coding practice Episodes 3 to 5](../research/TALK-APPLE-AGENTIC-CODING-PRACTICE-EPISODES-3-5.md)
- **Builds on:** [ADR 0001](0001-builtin-triage-task.md), [ADR 0014](0014-frozen-acceptance-tests.md), [ADR 0016](0016-verification-loop-and-test-quality-evidence.md), [ADR 0038](0038-warden-is-the-maintainer-in-a-three-role-factory.md)

## Decision

1. **Four parts on every task.** Each issue Warden accepts, design card, build ticket and dream issue states what is to be done, what it is not, why, and how Warden will know it is done and correct. The last is a check (frozen acceptance tests, an Atlas governed rule, a diagnostic or a measurement), never prose alone.
2. **Ask when context is missing.** Triage asks the person, as multiple-choice questions where possible, before guessing.
3. **A short brief, a long archive.** Each session starts from a brief of a few sentences (why the project exists, where its knowledge lives); decisions and rules live in the OKF bundle, which is pruned through its `status` and `stale_after` fields.
4. **Reviewable changes.** A build lands as a change about the size a person can review. Larger work is split into separate patches or pull requests, each reviewed against its plan.
5. **Rework restarts fresh.** After a rejected round, the next round is a new session started from the written findings, not a continuation of the argument. The cap of three rework cycles stands.
6. **Supervision points for hard bugs.** Investigate and report, plan, then fix, as separate sessions with the person or the judge between them where the task asks for it; triage, design card and build already follow this order.
7. **No unattended run without a checkable finish.** Long-running or parallel work is started only when item 1's check exists.

## Consequences

The design card and build-ticket templates gain the four fields. Nothing changes behaviour until the code does.
