# The judge: decisions a person delegates, learned from their own past answers

- **Status:** Proposed working draft (2026-12-19). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-19
- **Asked for by:** @trek-e, 2026-12-19: "they don't all have to be approved by a human. A human can create a judge module that decides for them based on past decisions ... hey, I found a pattern here. Would you like the judge to always make this decision for you?"; on person-only steps: "Yes, keep them mine".
- **Builds on:** [ADR 0008](0008-tiered-autonomy-and-merge-gates.md) (merge authority), [ADR 0015](0015-contract-review-human-gate.md) (human gate), [ADR 0012](0012-serialized-actions-state-writer.md) (ledger)

## Decision

1. **Ask, record, then offer.** Warden asks the person, records each answer with what was decided and why, and when the same kind of decision is always answered the same way, asks whether the judge should take it from now on.
2. **A delegation is explicit and revocable,** names the pattern, and is itself a recorded decision.
3. **The judge acts only inside the delegating person's role** and never beyond the pattern.
4. **Every judge decision is recorded** with the delegation and precedent, and reviews say it was decided by the judge on behalf of the named person.
5. **Anything outside a confirmed pattern goes back to the person,** and a pattern whose outcomes get worse (a reverted change, a failed check after merge) is flagged.
6. **The judge is its own identity,** separate from the agents that do the work, so no agent approves itself through it.
7. **Person-only by default:** compliance approvals, accepting a risk, publishing a release, any one-way door, and changes to Warden's own review rules, safety limits and the judge itself.

## Consequences

Solo developers hold every role, so the judge is how they hand off routine decisions. The MVP records decisions from the start so patterns can be offered later.
