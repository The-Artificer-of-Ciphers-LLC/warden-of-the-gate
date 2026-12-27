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

## Amendment (2026-12-27, proposed): what an offer shows, and what the judge reads

Always answering yes can mean that a decision is routine, or that the person has stopped looking. People approved 97% of one-step prompts in a vendor's data, and turned down 39% of whole plans ([research note](../research/AGENT-DESIGN-PATTERNS-GOOGLE.md), point 7). So item 1 is narrowed:

1. **An offer shows what came of the decisions,** not only that they were the same: how many there were, and how many were later reverted, reopened or overridden. Decisions whose outcome is not known yet are counted apart. Where none is known, the offer says so.
2. **A pattern with only yes answers says so in the offer.** It is still offered. The person decides.
3. **The judge reads evidence, not persuasion.** It gets the change, the executor's results and the precedents. What the working session wrote about its own change is marked as that session's claim, as PRD §3 [F] does for the card.
4. **A person sees both.** The card for a person still shows the session's reasons and the consequences, because a person needs them to decide.

## Consequences

Solo developers hold every role, so the judge is how they hand off routine decisions. The MVP records decisions from the start so patterns can be offered later.
