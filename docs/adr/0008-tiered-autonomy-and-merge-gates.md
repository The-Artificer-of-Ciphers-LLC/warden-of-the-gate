# Tiered autonomy with independent risk, evidence and severity gates

- **Status:** Draft
- **Date:** 2026-11-25 (revised from 2026-11-24 and 2026-11-16)
- **Decided by:** @trek-e
- **Research:** [Closing the Agentic Loop](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md)

## Context

The first design never merged: every PR ended at a human gate. The owner redefined the factory's role: merging and approving is what a software factory does, with human oversight. Authority must be grounded in explicit scope, change risk and verified evidence, not a model's confidence score.

## Decision

- **Tiered autonomy:** explicit scope/impact rules and independent verification determine eligibility. Severity and change risk are separate; uncertainty escalates. A clean diff or self-rated confidence cannot override risk or authority restrictions.
- **Auto-merge is the live default for eligible work**, including contributor PRs and factory-authored PRs. Shadow mode performs no GitHub writes; live actions are enabled through rollout gates. Warden does not write to a contributor's branch (revised 2026-11-25, see below).
- **Merge gate:** a blocker finding always stops a merge — not configurable. Major, minor and nit block only when enabled in config; all three are on by default (any nit can become a major with one change).
- Merge additionally requires current accepted review inputs, task-appropriate evidence, authorized scope, valid approvals, all GitHub-required checks/reviews, non-draft status and no stop/hold. Expected-head protection and outcome reconciliation prevent treating enqueue as merge.
- **Failing checks on contributor PRs: review only (owner ruling 2026-11-25: "We are a review agent for contributor, it is up to the contributor to address. at most we would approve/not approve CI runs, if CI runs are restricted to maintainer approval by the repo", confirmed "Yes, review only").** Red CI does not skip review. Review finds what is failing in the repository's GitHub Actions checks and reports it to the author as a finding, with a suggested change where useful. Warden never pushes commits to a contributor's branch. Where the repository requires maintainer approval before workflows run on a contributor's PR, Warden at most approves or does not approve that run; an unapproved run waits for the maintainer. Proposed, for the owner to confirm: approve only a run for the reviewed head, never for a PR that changes workflows or other human-gate paths. This replaces the 2026-11-24 ruling ("Let it push fixes") that let Warden push fixes to contributor branches.
- Other findings route to contributor correction or factory Rework. Waiting CI does not consume an AI session or necessarily require a human decision; only actual uncertainty/approval needs escalate.
- Enhancement and feature scope and acceptance criteria, `wontfix`, high-risk work, and changes to workflows, standing orders, access policy, `MAINTAINERS`, or Warden's own authority need the maintainer.
- The decision corpus informs proposals for expanding narrowly scoped standing authority. A maintainer approves each expansion before it takes effect; historical agreement alone never grants new permissions.
- Discord can carry revision-bound approval decisions from explicitly authorized maintainer identities. Record them on GitHub before acting. A Warden approval does not bypass repository-required reviews or checks.
- One-time action approvals expire after a configured time, or earlier on invalidated inputs (24 hours was the default until 2026-12-06; the code sets none since, and the owner's ruling is asked for in PRD §12). Approved design/scope persists until materially changed; silence and expiry never grant consent.
- Routine verified automation-origin dependency/CVE fixes auto-approve/merge within authority. Breaking, migration and high-impact changes escalate unless specifically preauthorized.

## P0 `PROOF-inbox` note: stop and decision authority

Evidence in [`proof/inbox/RESULTS.md`](../../proof/inbox/RESULTS.md). Stop (global and instance) is a control label whose state is derived from operator-attributed GitHub events; every writer re-reads it before each task and each effect, an unreadable control means stopped, and each environment posts a stop acknowledgement so status can report local versus remotely confirmed state. A maintainer's approval or denial must likewise be accepted only from an identity on the operator/maintainer list as recorded by GitHub's own event attribution, never from comment text alone. Cross-repository global stop remains unverified until the GitHub App exists (ADR 0011).

## Consequences

- The human gate shrinks to escalations; the revert and escape rate on auto-merges keeps the thresholds honest. The auto-merge rate is tracked and is not a target (owner, 2026-11-27).
- Contributor PRs: review findings, including failing checks, go back to the author. Warden makes no writes to a contributor's branch, so the fork-push capability tests and the rework accounting for such pushes are no longer needed. Approving a waiting workflow run needs its own capability proof: GitHub documents the approve endpoint for first-time contributors from public forks, and its use with the App's installation token is unproven.

## Proposed follow-up (2026-12-04): deployment and recovery

The [Dodds talk](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md) suggests considering post-deployment reconciliation, recovery evidence for irreversible changes, and collecting workflow friction for Retro. These are proposals, not owner rulings or implemented merge gates. Warden does not currently establish that it deploys every merged change; any future deployment tracking would need an explicit repository integration and must not report a missing or ambiguous observation as success. *Narrowed 2026-12-10* to the checks on the merge commit ([ADR 0018](0018-measured-not-estimated.md)); the part on recovery evidence rests on one unverified anecdote and is not proposed further.

## Evidence (2026-12-11): severity classes and post-merge checks

A vendor team (Kiro Crew) reports in a conference talk that blocking on every review comment never converged, and that it now separates blocking from non-blocking findings and runs a release check after merge ([note](../research/VIDEO-dhlpFrzDyoU-kiro-crew-software-factory-2026-12-11.md); the speaker's claims, partly matched by the team's public review prompts, no quality data given). The merge gate above is unchanged: nits block by default and each severity stays configurable. Proposal, not applied: once the pilot ledger exists, count rework cycles caused only by nit or minor findings, so the default can be checked against Warden's own data. A post-merge smoke check is a repository check that the PRD's Sweep record (ADR 0018) already captures; nothing new is proposed for Warden.

## Evidence (2026-12-12): autonomy capped by people, no documented rule for earning it

A vendor (Factory) describes agents whose human checkpoints are relaxed as the work proves reliable ([note](../research/TALK-ALVOEIRO-EARNING-AUTONOMY-MISSIONS-TO-WORKSTREAMS.md); the talk's transcript was not obtained, so this rests on the video description and Factory's documentation). Factory's documentation says an agent's autonomy starts at the user's default level and is capped by organization policy. It gives no rule that relaxes a checkpoint by track record, so how autonomy is earned there is unknown. The decision above is unchanged: a maintainer approves each expansion of standing authority before it takes effect, and historical agreement alone never grants new permissions (PRD §3: effective authority is the intersection of platform constraints, the operator-approved ceiling and standing orders). Proposal, not applied: when the pilot ledger exists, a proposal to widen a task class's authority cites that class's own rates of maintainer overrides, reverts and escaped defects ([ADR 0018](0018-measured-not-estimated.md)). The rates inform the maintainer; they never widen authority by themselves.

## Amendment (2026-12-28, proposed): what moved under the pull request since its review

PRD §3 says an automatic merge needs its "current base context" checked. Today review only notes that such a check is pending, and the merge gate looks at the base only where the repository's rules require an up-to-date branch. On the pilot repository, 249 of the last 300 squash merges were behind their base when they merged, and 125 of those shared a changed file with what had landed in the meantime ([research note](../research/VIDEO-AM5A4yig7UY-MEDALLION-REAL-TIME-DATA-2026-12-28.md)). That says how often the question arises, not how often it does harm.

1. **Code answers it, at the merge decision and again at delivery.** Warden compares the base the review saw with the branch as it is now, and lists the files that changed between the two. No model is asked.
2. **There are four answers.** The base did not move. It moved, and no file is shared. It moved, and these files are shared. Or it is unknown. Shared means that the pull request changes the file, or that a finding or the context pack of its review cites it. Unknown covers a failed read and a comparison that GitHub cuts short (it lists at most 300 files). Unknown is never shown as "did not move".
3. **The branch itself is read.** The pull request's `base.sha` can lag behind the branch, so it is not used to decide whether the base moved, in review either.
4. **An accepted review that follows a rebase keeps the base it was made on.** Today the record takes over the new base when the changed lines are the same, which hides that the code around them moved.
5. **The answer is recorded and shown on the card. It blocks nothing yet.** Whether shared files should make a merge wait is the maintainer's ruling, from the counts below. A repository rule that requires an up-to-date branch works as before.

**Measures, none based on time.** Merges by answer; and, for each answer, how many were followed by a failed check on the merge commit ([ADR 0018](0018-measured-not-estimated.md), 2026-12-10) or a revert. If shared files don't go with more failures, the check stays a line on the card.

## Amendment (2026-12-29, proposed): merge queue and red base

From the owner's own commands ([comparison](../research/COMMANDS-REVALIDATION-2026-12-29.md), K15 and K16). The pilot repository merges through a queue, and this ADR assumed an ordinary merge.

1. **Enqueue, then record what happened.** Where the base uses a merge queue, an eligible PR is enqueued at its reviewed head. The ledger says `enqueued` until GitHub shows the merge. Nothing waits for it.
2. **A dropped PR is read before it is enqueued again.** A failure the PR caused is a finding. A failure another PR caused allows one more enqueue of the same head. A red base, a timeout, a job that never reported or a person's removal goes to the maintainer.
3. **A red base holds merges, never reviews.** Merging onto a red base hides its cause and fails every group in the queue.

Not built: `mergePull` asks for an ordinary merge, and the reader of branch rules ignores `merge_queue`. How GitHub answers an ordinary merge request on such a branch has not been tried from Warden.

## P1 implementation record (2026-11-18, `CORE-approvals`, `CORE-stop`)

Code: [`packages/warden/src/approvals`](../../packages/warden/src/approvals/approvals.ts); tests `test/approvals.test.ts`. GitHub-native path: the writer posts `/warden approve|deny <id> bind=<digest>` instructions on the item; the Actions handler (`warden event handle`) turns the maintainer's comment into an intent using the GitHub-attributed author; the writer re-fetches the source comment, checks author and unedited state, checks the maintainer list from the default-branch policy, the binding digest, the current revision/policy/evidence and the expiry, then records the decision before anything can use it. Unauthorized, forged, replayed, conflicting, stale and expired decisions fail visibly. Action approvals expire after `approvals.actionExpiryHours` (default 24 at the time, unset since 2026-12-06; schema maximum 168) and expiry is re-checked at use time; feature-design approvals persist until the criteria digest changes. The author of a change cannot approve it (`requireIndependentApprover`). Standing-order `deny` prevents even requesting an approval. Merge itself (P4) is not implemented.

Offline review hardening: source verification looks up the comment on the target item and independently parses it with the event handler's shared parser. The command kind, approval ID, binding and reason must match the submitted approval/denial or override exactly. Both global and instance stops persist independent local latches before propagation; confirmed resume clears only its own scope and reports any other local stop still in force. Corrupt or unreadable local stop state fails explicitly rather than reporting running. These controls are covered by offline regression tests.

The later [App proof](../../proof/inbox/FINDINGS.md#owner-approved-app-proof-2026-11-18) demonstrates cross-repository control reads from Mac and real Actions, explicit operator resume and fail-closed behavior after installation-token revocation. The subsequent [production P1 acceptance](../../proof/inbox/FINDINGS.md#production-p1-acceptance-2026-11-18) verifies the actual CLI and Actions writer end to end: source-bound maintainer approval, material-revision invalidation, human-authenticated cross-repository global stop/resume, writer acknowledgement, ledger-integrity rejection and revoked-access fail closed. Human remote control requires the explicitly selected, verified operator GitHub CLI identity; the App does not acquire human resume authority. No production activation follows from these sandbox proofs.
