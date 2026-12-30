# Warden is the maintainer in a three-role software factory, working in tandem with Atlas and the builder

- **Status:** Proposed working draft (2026-12-19). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-19
- **Asked for by:** @trek-e, 2026-12-18 and 2026-12-19: "Warden is the issue/pr/bugfix engine atlas is the guide and adr/prd/rules enforcer and core is the builder"; "Core and atlas work in tandem with warden not developed by warden"; "Never pin we will develop in Parallel pinning leads to drift"; "I want to use okf as the documentation engine not write our own"; "Warden is still the mvp".
- **Builds on:** [ADR 0005](0005-releasable-and-configurable-per-repo.md) (per-repo config), [ADR 0008](0008-tiered-autonomy-and-merge-gates.md) (merge authority), [ADR 0009](0009-factory-product-boundary.md) (product boundary), [ADR 0014](0014-frozen-acceptance-tests.md) (frozen tests), [ADR 0032](0032-repeated-review-comments-become-owned-checks.md) (repeated comments become owned checks)
- **Changes:** the glossary entry "Software factory" (Warden is now one role in the factory, not the whole of it).

## Context

Warden was described as the whole software factory. The owner's concept is now a larger system with three roles that develop in parallel: a **builder** (taking the best concepts of Sandcastle, GSD Core and GSD Path, each run in its own container), a **guide**, which is gsd-atlas, enforcing decisions, requirements and governed rules with deterministic checks, and a **maintainer**, which is Warden. The aim is an autonomous factory that takes a concept to a full application. Warden stays the MVP, proven on GSD Core's issues and pull requests.

## Decision

1. **Warden is the maintainer.** It owns intake, triage, the stale clocks, review, rework, merge within its gates, sweep and retro. It runs the builder for fixes and features and asks Atlas for lookups (where Atlas wins the comparison of ADR 0029) and governed-rule results. Warden reads Atlas's verdict and never only its exit code: `gsd-atlas check` exits 0 for a change with rules it did not check, and its hooks let work through when Atlas cannot be reached. A result that is missing, unchecked or not enforced is shown as not checked and never counts as a pass (added 2026-12-29).
2. **Tandem, not ownership.** Warden does not develop Core or Atlas. On a repository it maintains, it triages and reviews what people send and may propose fixes, but it does not set that project's direction. Findings about Core or Atlas themselves go to their repositories as issues for their maintainers.
3. **Never pinned to each other.** Warden runs the current Core and Atlas processes, and each run records the versions it used. A record is not a pin.
4. **OKF is the documentation engine.** Rules, decisions, requirements, compliance packs and model cards that the factory shares are Open Knowledge Format concepts. Warden's ledger, intents and receipts stay in their current stores; [OKF backend evaluation](../research/OKF-BACKEND-EVALUATION.md) still holds for those. OKF is the shared knowledge layer, not Warden's database.
5. **Candidate rules go to Atlas.** A repeated review finding that is about the code (ADR 0032) becomes a proposed Atlas governed rule, written as an OKF concept with status `draft`, promoted only by a person. Atlas has no command that proposes a rule, so Warden proposes it as a pull request that adds the draft (added 2026-12-29).
6. **The builder never grades itself.** Warden's separate test session and frozen tests (ADR 0014) stay the judge of a build, whichever builder runs it.

## Consequences

- The glossary entry "Software factory" now means the whole three-role system; "Warden" means the maintainer role.
- Nothing changes in code until the matching implementation lands; this record names the boundaries the code must keep.
- The factory's name, repository layout and most open questions are tracked outside this repository until the owner settles them.
