# Approved criteria carry an ID to their proof, and small calls made alone are recorded

- **Status:** Proposed working draft (2026-12-23). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-23
- **Asked for by:** @trek-e, 2026-12-23: "research the BMAD-METHOD ... and adopt designs that would help improve our solution."
- **Research:** [BMAD-METHOD 7.3 against Warden](../research/BMAD-METHOD-COMPARISON.md)
- **Builds on:** [ADR 0014](0014-frozen-acceptance-tests.md) (frozen tests), [ADR 0015](0015-contract-review-human-gate.md) (the card), [ADR 0016](0016-verification-loop-and-test-quality-evidence.md) (executor evidence), [ADR 0038](0038-warden-is-the-maintainer-in-a-three-role-factory.md) (OKF as the shared layer), [ADR 0041](0041-the-judge-takes-delegated-decisions.md) (the judge)

## Context

Approved acceptance criteria are pinned as one text with one digest. Nothing says which frozen test proves which criterion, so a criterion that no test covers can pass unnoticed when every test is green. And when a session settles an ambiguous point by itself, it writes that into one free-text `interpretation` field, which nothing can count.

## Decision

1. **Each criterion has an ID.** On approval, every criterion and every must-not gets an ID that never changes and is never reused. A confirmed bug needs no approval (ADR 0014), so its IDs come from the done condition Triage states ([ADR 0042](0042-tasks-are-framed-to-be-checkably-done.md)). Where the request came from an OKF bundle that already has IDs, Warden keeps those and mints none.
2. **Tests name what they prove.** The test session returns, for each frozen test, the IDs it covers. That mapping is frozen with the tests.
3. **One evidence row per ID.** The executor's record shows, for each ID, the frozen tests that cover it and their result: passed, failed or not verified. The decision card and the PR body show the rows. The mapping is the session's claim; the results are the executor's.
4. **Gaps are found by a script, in both directions:** a criterion with no test, and a test that names an unknown ID. A criterion with no test is `not verified` and goes to the maintainer. It is never counted as passed.
5. **Only a maintainer drops a criterion,** with a reason, and the ID stays on record as dropped.
6. **Small calls are recorded one by one.** `interpretation` becomes a list. Each entry holds the decision, why, and the cost if it is wrong. The card shows them. Anything that crosses a boundary class is still the maintainer's decision, not a small call.
7. **The judge can learn from them.** When maintainers keep accepting the same kind of small call, it is a pattern the judge may offer to take (ADR 0041), inside that ADR's limits.

## Measures

None is based on time.

- Criteria that reached a merge marked `not verified`, or that were neither delivered nor dropped by a maintainer.
- Choices a maintainer later reversed that no session had recorded as a small call.

## Consequences

- Items 1 to 5 add fields and a script, and no extra model run.
- A test can name an ID and still prove it badly. The mutation check (ADR 0016) and the maintainer's reading of the contract (ADR 0015) stay the guard against that.
- Contributor PRs have no frozen set. For them the rows show what the linked issue asks for and which tests appear to cover it, marked as Review's reading.
- Atlas's request checklist (its ADR 36, Proposed) is the natural home for the IDs once both exist. Neither waits for the other.
- Nothing changes behaviour until the code does.
