# Talk Research: "Should This Merge?" — Itamar Friedman, Qodo

**Source:** AI Engineer YouTube channel. Publish date and length were not read from the video page (it could not be fetched); third-party listings say 3 December 2026 and about 12 minutes, unverified here. No session page or event name was found, so none is claimed.
- Video: https://www.youtube.com/watch?v=u97zh6Rx8to
- Transcript: [sources/friedman-should-this-merge-transcript.md](sources/friedman-should-this-merge-transcript.md). No caption times, so this note cites segment labels **[S1]** to **[S4]** (problem; three factors and output format; three lanes and rules; appendix).

**Speaker:** Itamar Friedman, CEO of Qodo, a code review vendor. Everything he shows is Qodo's product, so "do this" is also a sales pitch for it.
**Researched:** 2026-12-04.
**Confidence:** HIGH for what the talk says (full transcript read; one auto-caption copy). HIGH that Qodo ships the three-factor Merge Risk and the approval workflows he describes (Qodo's own docs and release notes, below). LOW for any accuracy or adoption claim: the talk gives none, and the "30%" green lane is a hypothetical.

> **Status: PROPOSED.** Nothing here changes code. No ADR is added. One small amendment to ADR 0015 and the PRD (section 3, risk paragraph, marked **[F]**) was written on 2026-12-04 as a proposal awaiting owner review, reshaped from the text below; see "Validation 2026-12-04" at the end.

## Why it matters to Warden

The talk argues that a code review's findings are not a merge decision: a merge decision needs a separate estimate of what can go wrong, split into blast radius, behavioral complexity and potential damage, with three approval lanes and a rule that the author must not score its own change. Warden already holds most of this position (ADR 0008, 0015, PRD section 3). The value is as an outside check, and for one real gap (blast radius is self-reported by the author, see below).

## Claims with segment citations

- **Findings and risk are different questions** [S1]. Findings say what is wrong; risk says what can go wrong, whether it can be reverted and recovered.
- **Three orthogonal factors** [S2]: potential damage (consequence, including business criticality), blast radius (reach, explicitly not criticality), behavioral complexity (not size; concurrency, ordering and algorithm changes are complex while small). He also asks whether a change is a one-way or two-way door, with database migration as the example [S2].
- **Output shape** [S2]: overall level, one sentence per factor, a next step, links to evidence, and a prompt an agent can use to move the change from medium to low risk.
- **Estimate, mitigate, re-estimate** [S2]: risk is not a one-time end-of-review gate; run it independently of findings, and prefer the same specification delivered at lower risk.
- **Three lanes** [S3]: low auto-approves, medium needs a human on the PR or work package, high also needs a human on the specification and plans. Unknown counts as high. Score the work package, not only the PR.
- **Do not let the coding agent score its own change** [S4]: same-session bias, plus bias in the harness. No study is named.
- **Risk is one signal, not the only one** [S4]: findings must also be addressed (not necessarily agreed with), and security review must pass. His own example: two PRs with the same overall risk differ in eligibility, and he says the difference is not the factor values.

## Verified against primary sources (Qodo's own docs)

| Claim | Source | Result |
|---|---|---|
| Merge Risk has three factors: blast radius, behavioral complexity, potential damage; overall Low, Medium, High | https://docs.qodo.ai/code-review/assess-pull-request-merge-risk ; release notes (Qodo 3.3, 17 November 2026) https://docs.qodo.ai/whats-new | Confirmed. Disabled by default in the docs; re-assessed on each push, analysing only new commits. |
| Each factor carries an explanation and supporting evidence | Same page | Confirmed. |
| Labels for overall risk and per factor | Same page, `[pr_risk]` TOML settings | Confirmed. |
| Auto-approve on conditions including Merge Risk; branch protection still applies | https://docs.qodo.ai/governance/set-up-approval-workflows | Confirmed (Beta). Conditions are findings, rules and Merge Risk; admin confirms auto-approve; "approval guards" by repo, path or author always block auto-approval, and an incomplete or skipped review cannot be approved. The "approved" label applies only to the exact reviewed commit and is removed on a new push. |
| Work-package scoring, Unknown when no failure scenarios | https://docs.qodo.ai/agentic-toolbox/agent-session-review-skill | Confirmed (Preview). Here the factors are Blast radius, Complexity, Damage per failure scenario, and Merge Risk shows Unknown if no scenarios were generated. This is stated as "Unknown", not as "treated as High". |
| "Unknown is high risk" [S3] | Not found in the docs read | Unverified as product behaviour. It is the speaker's advice. |
| "30% auto-approved" [S3] | Talk only | A hypothetical; no data. Not a measured result. |
| Self-scoring in the same session is biased [S4] | None given | Unverified. The cross-family review finding already cited in ADR 0015 (Kim et al., ICML 2025) is the better support. |

Qodo's pages do not report how accurate the risk estimate is. Not found: any published accuracy or false-approval rate for Merge Risk or auto-approve.

## Against Warden's code and docs on main

| Talk idea | Warden today | Verdict |
|---|---|---|
| Risk separate from findings | PRD section 3: "Risk is separate from finding severity"; ADR 0008 | Already held. |
| Model estimate sets approval lane | PRD section 3: "Do not turn a clean diff, low severity, code-size percentage or model confidence score into authorization"; ADR 0008; ADR 0015 ("set by the configured classes, never by a model's judgment") | Warden deliberately differs. Qodo's lane comes from a model rating; Warden's one-way-door floor comes from configured boundary classes (`packages/warden/src/verify/boundary.ts`, `implement/slice.ts`). Do not adopt the model-rated lane. |
| One-way / two-way door | ADR 0015, PRD section 3, decided 2026-11-26 | Already held, and stricter than the talk. |
| Complexity is not size | PRD section 3 rejects a code-size percentage as authorization; PRD structural-erosion decision | Already held. Behavioral complexity as a separate factor is not computed anywhere. |
| Unknown is high | PRD: "High-risk or uncertain work ... require a maintainer decision"; ADR 0008 "uncertainty escalates" | Already held. |
| Do not self-score | ADR 0015: fresh reviewer session, writer and reviewer model ids recorded. But `Merge Danger` in the PR body (`pr-body.ts`, `implement/slice.ts:51-59,249`) takes `blastRadius` and `why` from the Implement session itself | **Gap.** The door is floored deterministically, but the blast-radius text on the card is the author's own claim, unchecked. |
| Work package approval | Not found in PRD or ADRs as a unit; Warden approves one PR at a time | Not a gap for MVP. The stacked-PR case is already deferred. |
| Estimate, mitigate, re-estimate | Review and Rework loop exists; Rework addresses findings, not risk | Partial. A "reach the same acceptance with a smaller, reversible change" step is not defined. |
| Prompt to move risk from medium to low | Decision card has recommendation and approve/deny meaning (PRD) | Not specified for risk. |
| Three lanes | Two outcomes: eligible auto-merge, or maintainer decision card (boundary or uncertain) | The medium lane (human on the PR) and high lane (human on the spec) match Warden's existing split: a boundary change gets a proposed design (ADR 0015 owner ruling 2026-11-25). |

## Proposed changes (as first written; the applied form is in "Validation 2026-12-04")

1. **Do not take the author's blast radius as evidence.** Amend ADR 0015 and the PRD section 3 risk paragraph: the `Merge Danger` blast-radius text written by the Implement session is labelled as the author's claim; the decision card shows an independently derived reach instead, from the code graph (ADR 0029) and the configured boundary and shared-component paths, and the fresh Review session may add its own estimate, recorded with its model id. Neither sets the door type or any gate. Rationale: this is the one place Warden has the same self-grading shape the talk warns about, though it cannot loosen any gate today.
2. **Optional, later:** when Rework is offered on a risky change, a reviewer note may suggest the narrower, more reversible alternative (a smaller slice, a flag, a separate migration step). A suggestion on the card, not a gate.

Not proposed: a model-rated Low, Medium, High lane; auto-approval keyed to such a rating; work-package scoring.

## What NOT to take

- **A model-assigned risk level as authority.** It is the vendor's design and is exactly what ADR 0008 and the PRD rule out. Qodo can accept it because it also keeps branch protection, approval guards by path and author, and human approval above it; the talk itself says unknown must be high and risk is one signal among findings and security.
- **The 30% figure.** Hypothetical, with no measured basis.
- **"Software factory L4" as a target.** A label from the talk; no definition was given.
- **The self-scoring bias claim as evidence.** No source was named; rely on ADR 0015's cited study instead.
- **Qodo-specific behaviours** (labels, Beta approval workflows) as facts about the feature in general.

## Unverified

- Talk date, length and venue (video page unreadable here).
- Qodo's accuracy for Merge Risk, and its false-approval rate.
- Whether Qodo treats Unknown as High in the pull-request path (documented only for the Agent Session Review view as "Unknown").
- Caption recognition: "Coto", "Coder", "Codo" were read as Qodo.

## Validation 2026-12-04

Code references checked on `main`: the `danger` schema and `ImplOutput` (`implement/slice.ts:51-59`), `doorFor` (`:65`) and its use at `:249`, and `Merge Danger` in `factory/pr-body.ts` all match. The Implement session's `blastRadius` is printed unchecked; the `why` text already names the deterministic boundary classes when the floor fires and quotes the model's own door claim.

- **Applied, reshaped (proposal 1):** [ADR 0015](../adr/0015-contract-review-human-gate.md) proposed amendment and PRD section 3 **[F]**. The author's blast radius (and Triage's `blastRadius` in its proposal, which this note missed) is labelled as the session's claim. The derived reach shown beside it is what `doorFor` already computes (changed paths grouped by the configured boundary classes and shared-component paths); callers of changed symbols join only after an ADR 0029 lookup is adopted, since no graph lookup exists yet. Neither sets the door or a gate.
- **Rejected from proposal 1:** the fresh Review session adding its own blast-radius estimate. It is another unmeasured model claim; the talk reports no accuracy for any such estimate, and ADR 0008 keeps model estimates out of gates, so showing one adds noise without evidence.
- **Not applied (proposal 2):** a reviewer note suggesting a narrower, reversible alternative. A presentation idea with no evidence of need in Warden; revisit if maintainers ask for it on real cards.
- **Not proposed, unchanged:** a model-rated Low, Medium or High lane, auto-approval keyed to it, work-package scoring.
