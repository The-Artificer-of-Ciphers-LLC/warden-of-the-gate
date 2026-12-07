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

## 9. Addendum: the 28 comments tagged by role, and the leak-free score

Tags (ids, role, basis and a neutral rationale; no comment text): `proof/p7/results/context-comment-roles-2026-12-07.json`. Read in full by the agent from the scratch set. **Finding: all 28 comments are the maintainer pipeline's own triage output posted from the maintainer login** (diagnosis reports, agent briefs, triage notes, verdicts, dispositions), not human replies. Section 4's "possible leakage" is confirmed for most cases.

| Role | Comments | Meaning |
|---|---|---|
| states-outcome | 22 | names the category or disposition the case predicts (17 cases: "names"), or says information is missing / what is needed (3553, 3580, 47: "implies") |
| diagnoses (no category named) | 3 | issue-4869 (first comment), issue-5451 (both) |
| asks-a-question | 2 | issue-1650, issue-47 (first comment) |
| other | 1 | issue-4521 (a duplicate check) |

20 cases carry at least one states-outcome comment (the "(b)" group); 2 cases (5451, 1650) have comments that do not state it; 8 have no comment. The leak-free group (a) is therefore the 10 cases without a stating comment.

**Rescore of the existing full-context runs by group** (right of n; context-free 12-07 run in brackets):

| Group | n | Context run 1 | Context run 2 | Context-free |
|---|---|---|---|---|
| (b) comments state the outcome | 20 | 18 | 17 | 12 |
| (a) comments do not state it (5451, 1650) | 2 | 1 | 1 | 1 |
| (a) no comments | 8 | 7 | 6 | 6 |
| (a) total, leak-free | 10 | 8 | 7 | 7 |

All of the gain (+7 and +5 over 19) sits in group (b) (+6 and +5) plus 5061 (+1, no comment, label `type: chore` only; flips between runs).

**Third and fourth runs: leak-free arm for all 30.** The 22 states-outcome comments were removed from the 20 cases (the 6 remaining comments, labels, titles and bodies kept) and the 30 cases replayed twice, sequentially, same configuration (set SHA256 in `proof/p7/results/qwen4-triage-leakfree-2026-12-07.json`).

| Measure | 12-06 | Arm A | Arm B | 12-07 context-free | Full context 1 / 2 | **Leak-free 1 / 2** |
|---|---|---|---|---|---|---|
| Triage agreement (bar 90%) | 18 | 18 | 18 | 19 | 26 / 24 | **18 / 18 of 30 (60%)** |

- **The honest figure is 18 of 30 in both runs**, equal to the 18 to 19 of the context-free runs. Issue-time labels plus comments that do not state the outcome moved nothing that the noise does not explain.
- Noise between the two leak-free runs: 4 cases flip (3534 and 2167 right then wrong; 4521 and 3580 wrong then right). Totals equal by coincidence. 10 cases are wrong in both runs: 5061, 5451, 73, 2696, 3340, 4027, 4884, 5494, 3553, 47.
- The four `wontfix` cases (2696, 3340, 4884, 5494) fall back to likely-bug in both runs, exactly as context-free: their gain with full context came from the disposition text, not from the diagnosis.
- Rejections: 3 first replies (4039 schema, run 2; 4884 unparseable, run 2; 3580 unparseable, run 2); no whole attempt rejected; 30 sessions each. Prompt chars median 7003 (context-free 6767).
- Reading: the 0 to +1 in group (a) is inside the noise; **there is no measurement here that comments which do not state the outcome help triage**. Whether reporter comments would is untested: the set has none (no reporter comment precedes any decision).

## 10. Item 5: why a schema-rejected reply and an unparseable repair cost issue-3553 a whole attempt

Trace of run 1, attempt 1 (reply texts in scratch only):

1. First reply: 75 characters, finish `stop`, the model's tool-call markup naming a function `json` with an empty object, not a final answer (the session has no tools). `extractJson` took the `{}` from it, so the reply was "JSON" and the schema check rejected it: missing `kind`, `outcome`, `summary` (`runner/opencode.ts:347`, rejection recorded at `:349`).
2. The repair prompt went out (`opencode.ts:351-353`, text at `runner/agent-runner.ts:84-85`): "Your last reply was JSON but did not conform to the schema: ... Reply now with only the corrected single JSON object". It names the schema error; it does not say the reply was tool-call markup rather than JSON.
3. Repair reply: a complete 3496-character object that ends without its closing `}` (finish `stop`). At `opencode.ts:350` a reply that fails to parse never completes; the repair round is only `round === 0` (`:351`), so `:360-363` returns `failed: reply was not JSON` and the attempt is rejected.
4. Attempt 2 (a fresh session; `SESSION_ATTEMPTS = Infinity`, `config/defaults.ts:28`) was accepted.

Run 2: the first reply (unparseable: content after the object) was repaired in one round. So in run 1 two independent first-order faults (tool-call markup, then a missing brace) occurred in one attempt; the harness allows one repair round per attempt, then re-asks from scratch. Unknown: why the model emits tool-call markup in a no-tools session (the prompt says no tools; `agent-runner.ts:57-62`); the same unclosed-brace fault was 24 of 25 unparseable first replies in arm A, so it is a known repeated fault, not specific to 3553. Whether `json_schema` structured output removes it is unmeasured.

## 11. Updated next changes (none applied)

1. **Treat the 26/24 figure as invalid for qualification.** The headline for context is 18 of 30 (leak-free). A context benchmark needs reporter-side or third-party context only; the set has none, so context cannot be tested on this set. Source a set where comments precede the maintainer's pipeline (for example the first reporter replies, or the bot's output only on cases whose label is not named in it).
2. **Expected effect of changes to prompt rules is the open question**: 10 cases are wrong in both leak-free runs; the earlier note's rule-1 and rule-4 wording (73, 4521) and label review (5451, 3553, 4027, 47, 5061 and the four `wontfix` cases) are what remain. Measure each change over at least two runs of 30 (noise: 4 flips between identical runs).
3. **Closing brace and tool-call markup first replies** (item 5): candidate harness change is a repair prompt that names what the reply was (markup versus object) and a second repair round; unmeasured. Needs owner/orchestrator decision; not applied.
4. The coordinator's earlier items 1 and 4 stand.

## 12. Not verified (addendum)

- The role tags are the agent's reading; a second reader could differ on the 3 "implies" tags (3553, 3580, 47) and issue-1650. Removing them or the "names" ones only: the leak-free arm removed all 22.
- Whether the maintainer pipeline's text is also visible to a live triage run: unknown (it is posted before the label, after the issue).
- Why the model emits tool-call markup in a session without tools.
