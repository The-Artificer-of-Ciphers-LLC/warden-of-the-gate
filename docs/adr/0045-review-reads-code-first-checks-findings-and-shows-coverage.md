# Review reads the code first, checks each finding before grading it, and shows what it covered

- **Status:** Proposed working draft (2026-12-23). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-23
- **Asked for by:** @trek-e, 2026-12-23: "research the BMAD-METHOD ... and adopt designs that would help improve our solution."
- **Research:** [BMAD-METHOD 7.3 against Warden](../research/BMAD-METHOD-COMPARISON.md)
- **Builds on:** [ADR 0015](0015-contract-review-human-gate.md) (what the human reads), [ADR 0018](0018-measured-not-estimated.md) (measured), [ADR 0021](0021-cross-family-review-panel.md) (one review per head), [ADR 0028](0028-output-rules-written-once-and-checked.md) (rules written once), [ADR 0044](0044-every-part-must-beat-its-absence-on-replay.md) (beat its absence)

## Context

A reviewer who has read the author's account of a change tends to check that account and not the code. Today's packet avoids this by accident: it carries the title and the diff, and neither the issue nor the PR description. PRD §5 plans to add the contract, and to put it first. Separately, one session both raises a finding and sets its severity, with no written scale, and nothing in an accepted review says what the session read.

## Decision

1. **Order is a replay arm, not a change.** The arm sends the review session the diff and repository first and records its findings. A second turn adds the issue, the approved criteria and the test diff, and the session may add findings. A last turn adds the PR's own description, with each concrete claim to be checked against the code. Warden holds back each part until its turn, so the order does not depend on the model obeying an instruction. The arm runs beside today's packet and a contract-first packet. PRD §5's "Review reads the contract first" stands until the owner rules on the result.
2. **A written severity scale.** The rule table (ADR 0028) gains one sentence per severity: what a single occurrence does to a user or maintainer. How rare it is, how hard it is to fix, and whether it predates the change play no part. The owner agrees the wording before either label on a disputed case is treated as correct.
3. **Check, then grade.** As a second arm, a fresh session receives each finding without its severity and tries to disprove it against the code. It answers confirmed, plausible (naming the check that would settle it) or refuted (naming the line that disproves it). Severity is set after that. A refutation is evidence and not a verdict ([ADR 0048](0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md) item 4): the finding is kept with the refutation and the line it names, and the maintainer's setting for uncertain findings decides what happens to it. A finding that would be a blocker is never withheld on a model's refutation (owner, 2026-11-28: blocking findings never drop). This is one step inside a single review of a head, not a second review, so ADR 0021's bound holds. The maintainer's setting for uncertain findings (PRD §5) decides what happens to a plausible one.
4. **Coverage comes from Warden's record.** The accepted review lists the changed files that were delivered whole, those delivered as a patch, and the callers and tests the session opened, all taken from the packet and the tool log. If a changed file was neither delivered nor opened, the session is asked for it. If it is still missing, the review ends `incomplete`. An incomplete review is never "no findings" and never satisfies the review gate.

## Measures

None is based on time.

- **Items 1 and 3:** known defects found, findings a maintainer dismisses, and findings per clean case. The baseline may use the same tokens as the arm (ADR 0048 item 3). An arm is dropped if it loses a known defect that the baseline found, and adopted only if it does better (ADR 0044).
- **Item 2:** how often the same defect gets the same severity across repeat runs.
- **Item 4:** planted cases in which a changed file cannot be read; none may come back clean.

## Consequences

- Item 4 needs no model and can be built first. Item 2 is wording and a check.
- Items 1 and 3 make a review longer. Item 3 may not pay: on the 2026-12-12 replay, 13 of the 14 findings on clean cases were true.
- Nits remain findings (owner ruling). A nit goes through the same check.
- Nothing changes behaviour until the code does.
