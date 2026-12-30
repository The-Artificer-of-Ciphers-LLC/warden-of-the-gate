# Repeated review comments become owned repository checks, promoted to deterministic only by agreement

- **Status:** Open, revised as evidence arrives (2026-12-04). Nothing here changes behavior until the code does.
- **Date:** 2026-12-04
- **Research:** [Jain, "Fighting Slop"](../research/TALK-JAIN-FIGHTING-SLOP.md) (Aviator, AI Engineer Code Summit 2026), with the speaker's article and the Aviator Verify documentation; [Poehnelt, "Agent Migrations with ast-grep"](../research/TALK-POEHNELT-FINISHING-AGENT-MIGRATIONS-AST-GREP.md) (2026-12-07, for "Evidence from migration ratchets")
- **Builds on:** [ADR 0010](0010-yaml-business-rules.md) (declarative policy, one home per setting), [ADR 0016](0016-verification-loop-and-test-quality-evidence.md) (promotion of a pilot check by counted evidence), [ADR 0018](0018-measured-not-estimated.md), [ADR 0023](0023-promise-checks.md) (per-repository checks), [ADR 0028](0028-output-rules-written-once-and-checked.md) (each rule is checked or marked as judgment)

## Context

A repository's maintainers say the same things in review again and again: every outbound call needs a timeout, user-facing text goes through the message helper, values read from the URL are validated. Warden has two places this could land today and neither fits. Promise checks (ADR 0023) are numeric measures a maintainer declares by hand. ADR 0028 governs Warden's own output rules, not a repository's. A dismissed finding keeps a free-text reason and nothing else (`dismiss-finding`, `packages/warden/src/writer/protocol.ts:12`; `src/state/model.ts:92-93`), and Retro reads decisions, denials and escapes, not the repository's own comment history (`src/retro/gather.ts:10-20`).

Ankit Jain (Aviator) describes the mechanism. His team mined a year of review comments into candidate rules, kept 64 as invariants, and recorded for each a scope, how it is verified, where it came from, and a named owner ("if you don't have an owner for a rule, this rule will become stale"). An agent then wrote deterministic scripts for the rules that allowed it and ran them in shadow beside the model before promoting them: 19 of 64 reached that point. The numbers are self-reported by a vendor team of nine and carry no baseline, so they are evidence that the mechanism is buildable, not that it pays. The talk does not say what agreement was required before promotion; one commenter on his article noted that agreement on historical pull requests flatters and the signal that matters is disagreement on new ones.

This ADR keeps the part that is Warden's kind of rule (a named owner, a stated way to check, no model in the gate) and drops the parts that are not (a model choosing which rules apply, a model's confidence as a verdict, "stop reading the diff").

## Decision (proposed)

### 1. Retro lists candidate checks; it never activates one

Retro may read the repository's recurring maintainer review comments over a window, and the dismissed-finding reasons in the ledger, and list candidate repository checks in its scan report. A candidate is a draft. It has:

- the rule, in one sentence stating one requirement;
- a **scope** that is a path glob or language only, never a model's judgment of relevance;
- a **verifier**: a repository command or pattern check the executor can run (a trusted command from the base revision, as in ADR 0023), or the explicit mark `judgment` (ADR 0028);
- **provenance**: links to the comments or ledger entries it came from;
- an **owner**: a named maintainer. A candidate with no owner cannot be activated.

Retro only proposes (PRD §5 Retro). A maintainer activates a candidate by changing `.github/warden.yml` or `.github/ORDERS.yaml`, which is a configuration change that gets the ordinary review and maintainer decision (as for a promise, ADR 0023). The home (warden.yml or ORDERS) is for the owner to choose, as in ADR 0023. *2026-12-29:* a candidate about the code that Atlas can check goes to Atlas instead (ADR 0038 item 5). One whose verifier is a repository command, or a `judgment` check, stays here.

### 2. A check with a verifier runs as evidence; a `judgment` check is a Review prompt, not a gate

A check whose verifier is a command runs in the executor and its output is evidence, like a promise check. A `judgment` check is passed to Review as a rule to apply, which can raise a finding like any other, and no `judgment` check can by itself block a merge beyond the findings rules already in ADR 0008. An unsupported check is reported as unsupported, never as a pass (ADR 0016, 0017).

### 3. A judgment check becomes a command only by replay agreement

When a `judgment` check is rewritten as a command, both run side by side in shadow and nothing is gated. The command replaces the judgment only when, on the repository's merged and closed pull requests held out from the ones the command was written from (the dev and holdout split of PRD §11, ADR 0027):

- the command and the judgment disagree on no case a maintainer judges the command got wrong, and
- the same holds over a fixed window of new pull requests after activation, with the count of disagreements reported.

The exact counts follow the shape of ADR 0016's pilot gate (confirmed catches, a minimum number of runs with no wrong result) and are for the owner to set; this ADR proposes the shape, not the numbers. Agreement measured only on the pull requests the rule was mined from proves nothing, for the reason ADR 0018 already gives.

### What this does not change

- No model decides which checks apply, whether a check held, or whether a merge is allowed (ADR 0008).
- Warden does not read maintainers' comments as authority. A recurring comment becomes a candidate; only a maintainer's configuration change makes it a check.
- Triage, Review and Implement are unchanged until a check is activated. A repository that declares none sees no difference.
- Content from comments is untrusted text (ADR 0004). A candidate quotes comments by link and excerpt, and the command in a verifier is written by a maintainer, never copied from a comment.

## Consequences

- A repository's recurring review feedback gets a path to a check without the maintainer remembering to write it; the cost is one more Retro section and maintainer attention to approve or drop candidates.
- An owner field on every check makes staleness visible: Retro can list checks whose owner has not touched them, or that no longer match any file, as proposed retirements.
- Each activated command adds executor runs under the existing run budget (ADR 0023).
- The evidence base is thin: one vendor's account. The first build should be Retro's candidate list alone (read-only, no activation), so the owner can judge from real candidates whether the yield justifies steps 2 and 3.
- Dismissed-finding reasons are free text today. A closed set (Aviator's are false positive, does not apply, flaky, accepted risk, fix in follow-up) would make the counts in step 1 reliable; that is a separate small decision below.

## Evidence from migration ratchets (added 2026-12-07)

[Poehnelt](../research/TALK-POEHNELT-FINISHING-AGENT-MIGRATIONS-AST-GREP.md) runs the same mechanism on a migration: one mechanical rule per old pattern, with the existing violations on a per-rule `ignores` list that is the to-do list and only shrinks. His benchmark (212 runs, his own data on frontier Claude models, harness not found, so a speaker's claim) reports that agents stop when their own check is green (96 of 96 runs) and that without rules 0 of 8 real-code runs finished. Two details bear on a repository check here; neither changes the decision above.

- **A check is tried against its cheapest evasion.** A rule says what fails, not what replaces it, so agents took the smallest edit that cleared it (`Effect.orDie`, `Effect.orElseSucceed(() => [])`: both documented to hide the failure from the type). A candidate's verifier should name that nearest evasion and be shown to catch it, in the same spirit as ADR 0017 ("checks must prove they can fail").
- **A check that meets existing violations is a ratchet** (PRD section 7 **[R]**, **[G]**): the baseline lists paths, factory work may delete an entry and never add one, and the check and baseline sit outside what the agent edits. Inline exemption comments are not accepted: in his discarded round that allowed them, agents invented IDs 23 to 37 times per run.

## Proposed amendment (2026-12-10): activated checks reach the writer, as a replay arm

Research: [Finch, "Building a Safe Software Factory"](../research/TALK-FINCH-SAFE-SOFTWARE-FACTORY.md) (Sonar). Proposed working draft (alpha rule, owner 2026-12-05); the decision above is unchanged.

The talk's "knowledge loop" feeds what review has learned back to the coding agent, so that it "can probably do a better job the first time" with "fewer review laps". That is the speaker's claim with no measurement. In this ADR an activated check reaches Review (as a rule or as executor evidence) and reaches Implement and Rework only as a failure in the verify-and-continue loop (ADR 0016), after the code is written. Whether stating the check before the code is written helps is a replay question:

- **Arm:** the Implement and Rework packets with, and without, each activated check that applies to the scope's paths (its one-sentence rule and, where it has one, its verifier command the session may run). The check is still enforced the same way in both arms; only what the writer is told changes.
- **Measured on the cases both arms pass** (PRD §11 **[H]**): rework cycles per factory PR, findings per review raised by an activated check, verify-and-continue turns, and tokens. The overlap check of ADR 0030 applies: every case the baseline got right that the arm changed is listed.
- **Adopted** only if the arm is better on at least one of them and not worse on any beyond the interval ([ADR 0044](0044-every-part-must-beat-its-absence-on-replay.md), 2026-12-21); otherwise the checks stay where they are.

Until a repository has activated checks, the arm cannot run; on the pilot it waits on step 1 of this ADR.

A related question from the same talk is recorded for the owner in PRD §12 and not applied: whether Retro should propose issues that shrink a ratchet baseline, so that a baseline which may only shrink does shrink.

## Evidence (2026-12-11): same root cause across rounds

A vendor team (Kiro Crew) reports that a reviewer asked to clear every comment kept finding new ones each round. Its public review prompts say that after repeated blocked pushes the reviewer must list every other site of the same root cause in one pass, and that a ruling covers the same instance and its variants but not a different defect elsewhere ([note](../research/VIDEO-dhlpFrzDyoU-kiro-crew-software-factory-2026-12-11.md); the prompts were read in part, no effect size is given). Proposal, not applied: a replay arm for Review and Rework that asks for all sites of a root cause after a second blocked round, compared on rework cycles per factory PR and findings per review, and adopted on the same terms as the arm above.

## Evidence (2026-12-12): improve the system after a bad result

A talk description names improving the system after a bad result as a practice ([Meijer note](../research/TALK-MEIJER-LOW-HANGING-FRUIT.md); transcript not obtained, no measurement given). That is this ADR's loop. Proposal, not applied: count the maintainer overrides in a Retro window that became a replay case or a candidate check, beside those that did not, so the loop's coverage is visible.

## Evidence (2026-12-12 audit): ideas in earlier notes not carried above

Proposals, not applied. The sources are talks and one team's reported practice.

- **A rule's message has three parts:** what was done, why it is banned (the root cause, not the rule restated), and what to do instead ([framework corrections note](../research/FRAMEWORK-CORRECTIONS.md)). This is the same point as question 5: a rule that only says what fails invites the nearest evasion.
- **The Retro change shows its own weight:** which rung each correction landed on, how many rules exist, and any two that conflict (same note; [pitfalls note](../research/PITFALLS.md)).
- **A list of old instances.** A report, with no model, of the remaining instances of a banned or deprecated pattern, oldest first, since agents copy what the repository already holds (the notes call it a "garden" report; pitfalls note; [features note](../research/FEATURES.md)). The PRD's open question on Retro proposing baseline-shrinking issues is the nearest existing text.
- **What was argued on a PR and how it was settled** (fixed, accepted risk, follow-up), recorded per PR for Retro ([Jain note](../research/TALK-JAIN-FIGHTING-SLOP.md)). Question 3's closed dismissal reasons are the part already asked.

## Questions for the owner

1. Build only step 1 (Retro's read-only candidate list) first and judge yield before steps 2 and 3?
2. Home for activated checks: `.github/warden.yml` (with promises) or `.github/ORDERS.yaml` (with other gates)?
3. Should `/warden dismiss` take a closed reason (for example false positive, does not apply, accepted risk, fix in follow-up) plus optional text, so Retro can count overrides by cause? The names are Aviator's and untested here.
4. Promotion counts for step 3: reuse ADR 0016's shape (a minimum number of confirmed disagreements resolved and runs with no wrong result), and at what numbers?
5. Should a candidate's verifier name the nearest evasion it must also catch (for example the migrated form of the old pattern) before a maintainer activates it? One speaker's data supports it; Warden has not measured it.

## Related

- [ADR 0015](0015-contract-review-human-gate.md) and [ADR 0020](0020-review-attention-and-maintainer-understanding.md): the talk's "stop reading the diff" is not adopted; boundary and attention classes keep a human on the code that matters
- [ADR 0021](0021-cross-family-review-panel.md): the talk's "Argue" step is covered by the opt-in review panel
- [TALK-SLOP](../research/TALK-SLOP.md): the same conclusion (a repeated correction belongs in an executable check), reached from the author side
- [Poehnelt note](../research/TALK-POEHNELT-FINISHING-AGENT-MIGRATIONS-AST-GREP.md): a ratchet's ignore list as the to-do list and shortcut rules, from one speaker's migration benchmark
- [Finch note](../research/TALK-FINCH-SAFE-SOFTWARE-FACTORY.md): the knowledge loop behind the 2026-12-10 replay arm
- [Meijer note](../research/TALK-MEIJER-LOW-HANGING-FRUIT.md): a talk description naming system improvement after a bad result; no data
