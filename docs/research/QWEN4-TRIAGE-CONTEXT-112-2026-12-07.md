# Qwen4 triage replay with issue-time labels and comments, issue #112

**Domain:** Cause 6 of [REPLAY-AGREEMENT-CAUSES-2026-11-28.md](REPLAY-AGREEMENT-CAUSES-2026-11-28.md) (triage cannot see what the maintainer saw), tested: the 30 triage cases rebuilt with the labels and human comments as they stood when the maintainer's expected outcome was decided, replayed twice with `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`.
**Run:** 2026-12-07, triage only, two sequential runs of 30 cases, harness `work/issue-112-triage-packet` (PR 289, not yet merged when run) plus the builder change in this PR.
**Confidence:** HIGH for the counts (report and trace files). The reading of WHY agreement rose is LOW: every comment shown was written by the maintainer's own account (section 4), so the rise cannot be separated from the maintainer's reasoning leaking the answer.

> **Status: measurement only. Not qualified.** The set is agent-decided (`ownerReviewed: false`). No prompt, rule, label, setting or workflow was changed. Numbers and ids only: raw issue and comment text stays in the instance and scratch directories outside the repository. Part of #112.

## 1. The rule (`proof/p7/context.ts`, pinned by `packages/warden/test/p7-issue-context.test.ts`)

1. **Decision event.** From the issue events API: the earliest `labeled` event for the label the expectation comes from (`decisions.proposed.json` provenance `expectationLabelledBy.label`), by that labeller, on that UTC date. Its timestamp is T. 29 of 30 cases have exactly one such event; issue-47 has two labelings of `needs-info` (2026-05-22 and 2026-05-26) and the provenance date selects the second.
2. **Comments.** Issue comments created strictly before T, in time order, leaving out accounts of type Bot or login ending `[bot]`, and bodies the live builder (`triage/slice.ts`) calls machinery (Warden intent, receipt and ledger marks, `<!-- warden-effect`). Comments are shown by their author login and their creation time, as in live triage.
3. **Labels.** The labels standing from label events strictly before T, less the predicted label, less every label added in the decision run. The decision run is the uninterrupted run of the labeller's own label changes that contains the decision event; it ends at any other actor's event. Labels set in the same batch (for example `bug` one second before `confirmed-bug`) are therefore not shown; a label set earlier by the labeller and followed by another actor's event (for example `type: chore`) is shown. `needs-triage` (set by the intake bot, removed by the decision) is shown when it stood before T.
4. **Cannot be established:** no matching `labeled` event gives no context and is listed. Result: **0 of 30** (all 30 cases found their event), so none was left without context.
5. Issue title and body are still the current text, not an issue-time reconstruction (unchanged); whether any body was edited after T is **unknown** (the events API does not record it). No comment shown was edited after T (checked on `updated_at`: 0).

Build: `node proof/p7/build-set.ts --curated-by agent-decided --out SCRATCH/set.json --decisions proof/p7/decisions.proposed.json --context-summary SCRATCH/summary.json`. Set file SHA256 (triage-only part) `1d268a08afd0a94fc5c5b528d6fa7e8d6909d01f7a16f040b887b91693961eb6`.

## 2. What the 30 packets contain

- 30 of 30 cases have context; 22 have at least one comment, 8 have none (5061, 5189, 3241, 3534, 5560, 73, 1451, 2613). 28 comments in total (6 bot comments left out), 0 edited after T.
- **28 of 28 comments shown are by the maintainer's own login (`trek-e`, the labeller).** No reporter comment precedes any decision in this set. Comment text per case runs from 616 to 6171 characters. Median prompt size rose from 6767 (context-free run) to 9051 characters.
- Labels shown: 22 of 30 cases show at least one label (mostly the bot's `needs-triage`; 3553 shows `enhancement` and `needs-review` as well; 5061 and 4521 show `type: chore`).

## 3. Result

| Measure | 12-06 | Arm A | Arm B | 12-07 context-free | **Context run 1** | **Context run 2** |
|---|---|---|---|---|---|---|
| Triage agreement (bar 90%) | 18/30 | 18/30 | 18/30 | 19/30 | **26/30 (87%)** | **24/30 (80%)** |
| Triage sessions for 30 cases | 75 | 108 | 167 | 30 | 31 | 30 |
| First replies rejected | n/r | 58 of 108 | 104 of 167 | 3 | 3 | 1 |
| Session wall s median / p95 / max | | | | 26 / 42 / 48 | 27 / 63 / 63 | 25 / 66 / 68 |

Per-case numbers: `proof/p7/results/qwen4-triage-context-2026-12-07.json`.

**Noise between the two context runs: 2 of 30 cases flip (issue-5061 right then wrong, issue-47 right then wrong); labels agree on the other 28.** Cases right in both runs: 24; wrong in both: 4 (5451, 73, 4027, 3553); one run each: 2.

Changes against the context-free 12-07 run (19/30; right is the label match):

| Case | Expected | Context-free | Run 1 | Run 2 | Context shown |
|---|---|---|---|---|---|
| issue-2696 | not-actionable | likely-bug | right | right | 1 maintainer comment, no labels |
| issue-3340 | not-actionable | likely-bug | right | right | 2 maintainer comments, `needs-triage` |
| issue-4884 | not-actionable | likely-bug | right | right | 1 maintainer comment, `needs-triage` |
| issue-5494 | not-actionable | likely-bug | right | right | 1 maintainer comment, `needs-triage` |
| issue-4521 | feature-proposal | not-actionable | right | right | 2 maintainer comments, `needs-maintainer-review`, `needs-triage`, `type: chore` |
| issue-5061 | likely-bug | feature-proposal | right | wrong (feature-proposal) | no comment, `type: chore` |
| issue-47 | needs-info | likely-bug | right | wrong (likely-bug) | 2 maintainer comments, `bug` |
| issue-4027 | not-actionable | feature-proposal | wrong (needs-info) | wrong (needs-info) | 2 maintainer comments (6171 chars), `needs-triage`: label moved, still wrong |

No case that was right context-free became wrong. By group: the 22 cases with comments were right 19 and 18 of 22 in the two runs (context-free: 13 of 22); the 8 without comments were right 7 and 6 of 8 (context-free: 6 of 8). Nearly all of the gain is in the cases that carry comments.

## 4. Reading, and what it does not show

- **Shown:** supplying issue-time context through the live packet builder moved triage agreement from 18 to 19 of 30 context-free to 26 and 24 of 30, and moved all four `wontfix` cases the earlier note called unreachable from title and body (2696, 3340, 4884, 5494) to `not-actionable`, in both runs.
- **Not shown:** that the model now reasons better about the issue. Every comment is by the maintainer's account, written before the label. A comment of that kind may state the maintainer's judgement, a request for information, or a diagnosis; whether any of them states the outcome is **not read in this note** (comment text is not copied here). A crude check (the outcome's vocabulary, such as "confirmed", "approved", "out of scope", "reproduce", found in a comment) matches 10 cases, right in 10 of 10 in run 1 and 9 of 10 in run 2; the 20 others were right 16 and 15 times. The check is coarse; it does not clear the leak question. Whether the maintainer's account posts by hand or by automation is **unknown**.
- **Consequence for the measurement:** the benchmark with context tests "can the model read the maintainer's own pre-decision remarks", which a live run on a new issue (before a maintainer has spoken) does not have. For the 8 cases with no comment the context-free and context results are the same except 5061 (a `type: chore` label, flips between runs).
- The cause of the changes in 5061 and 47 is **unknown**: each flips between two runs of the same configuration.

## 5. What is still rejected (traces)

- Run 1: 31 sessions for 30 cases; 3 first replies rejected: 2613 unparseable (mismatched bracket, repaired), 3553 schema (missing `kind`, `outcome`, ...) then the repair reply unparseable (missing `}`), so that whole attempt was rejected and attempt 2 was accepted. Run 2: 1 first reply rejected (3553, unparseable: content after the JSON object), repaired.
- 0 rejections for prior-decision, escalation, proposal, severity, risk or quickWin.
- issue-3553 is the only case in either run with a rejected whole attempt or a rejected reply in both runs; all its finishes were `stop`.

## 6. Still wrong in both runs (4 of 30) and what the prompt showed

All prompts: the fixed method and rules, `ISSUE #1`, `author: reporter`, labels line, body, `CONVERSATION` as given, no tools, no repository. Identical packets in both runs.

| Case | Expected | Got (both runs) | Prompt context |
|---|---|---|---|
| issue-5451 | likely-bug | feature-proposal | `needs-triage`; 2 maintainer comments (664 and 616 chars); prompt 7890 chars |
| issue-73 | feature-proposal | not-actionable | labels none, conversation none (no label or comment preceded the decision: it was the first event 2026-05-22, a phase tracking issue); prompt 6912 |
| issue-4027 | not-actionable | needs-info (context-free: feature-proposal) | `needs-triage`; 2 maintainer comments (4818 and 1353 chars); prompt 11677 |
| issue-3553 | needs-info | feature-proposal | `enhancement`, `needs-review`, `needs-triage`; 1 maintainer comment (1368 chars); prompt 8235 |

- 73: no information a maintainer saw earlier exists in the public record; the context-free reading ("already implemented") is unchanged. Rule wording (rule 1 versus rule 4) is untouched and still unmeasured.
- 5451, 3553, 4027: context was present and did not produce the expected label. The label itself may be the question (agent-decided set): in 3553 `needs-reproduction` was mapped to needs-info; in 4027 the maintainer put `wontfix` with a long comment before it.
- 5061 (run 2) and 47 (run 2) are single-run wrongs.

## 7. Next changes, by evidence (none applied)

1. **Decide what the benchmark should see.** The set's context is the maintainer's own text. Options for the owner or orchestrator: keep it (measures reading maintainer remarks), or drop maintainer-authored comments and keep only reporter/third-party ones (here: none exist, so those cases fall back to labels only). Without this, the 26/24 figure should not be compared with a bar the live task has to meet. Touches 22 cases.
2. **Read the 22 comments' roles** (answer-stating versus question-asking versus diagnosis) and tag each; then report agreement on the cases whose comments do not state the outcome. Mechanical, no model.
3. **Repeat the context run at least once more**: 2 of 30 flip between two runs, and the two runs differ by 2 in total (26 and 24).
4. **issue-73 and issue-4521 rule wording** (rule 1 "already implemented", rule 4 test-maintenance) stays the open prompt question for the cases context cannot reach (73 still wrong).
5. **issue-3553 output reliability**: the only case with a rejected whole attempt (schema then unparseable repair) in either run; the repair prompt text (`runner/agent-runner.ts:81-82`) is the place to look.
6. Owner review of the labels of 5451, 3553, 4027 and 73 (agent-decided).

No numeric caps are proposed.

## 8. Not verified

- Whether any maintainer comment states the outcome (text not read in this note).
- Whether bodies were edited after T.
- Whether the maintainer account's comments are written by hand or by tooling.
- Why 5061 and 47 flip between runs.
- Review half: not run.
- The PR 289 harness was run from its branch; effect of its merge into main: none expected, not tested.
