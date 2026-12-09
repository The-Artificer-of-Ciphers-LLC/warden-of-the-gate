# Qwen4 replay on the agent-decided curated set (60 cases), issue #112

**Domain:** Replay numbers for `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the set built from `proof/p7/decisions.proposed.json`, per-task timings, and a case-by-case comparison with the 2026-11-28 recorded run.
**Run:** 2026-12-06, one run, 17895 s (4 h 58 min) by the command's own timer.
**Confidence:** HIGH for the numbers (copied from the replay's own output and saved report). LOW for generalising: one run, no variance measured.

> **Status: measurement only. Not qualified, and nothing here claims qualification.** The set is **agent-decided**: every decision in `decisions.proposed.json` has `ownerReviewed: false`; only the owner signs (D4). No setting, label or rule was changed. Part of #112.

## 1. Setup

- Set: built with `node --experimental-strip-types proof/p7/build-set.ts --curated-by trek-e --decisions proof/p7/decisions.proposed.json --out <scratch>/set.json`. 30 review (PR) and 30 triage (issue) cases, `synthetic: false`, 8 cases dropped by the decisions (issues 3993, 646, 216, 381, 1697, 1989; PRs 3107, 3140). SHA256 `5ee6e613ad16115cc4cf51e17a5d4381657442c35befe9f803f402d660e49e41`. `build-set.ts` reads only the `drop` list (`proof/p7/build-set.ts:15-16`); the per-case `proposal` entries are not applied. The file holds third-party text and is not in the repository.
- `--validate-only` with the lookup clone: 60 counted, 0 rejected.
- Model: `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` at `http://127.0.0.1:11234/v1`, `--context-limit 1048576` (the server's reported `context_length`; no output limit, the server reports 65536 as agent budget and the flag is optional). Configuration key from the report: `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit | opencode 2.x | effort unset | sampling unset | structured-output prompt-only`.
- Model selection: `warden replay` has no `--model` flag; the model is the first `runtime.modelPool` entry of the trusted policy (`packages/warden/src/commands/replay.ts`, `selectedModel = cfg.runtime.modelPool[0]`). The run used a scratch git repository outside this repository whose `.github/warden.yml` names the Qwen4 id, passed with `--repo-dir` and `--trusted-ref main`. `.github/warden.yml` in this repository was not changed.
- Command: `node packages/warden/dist/cli.js replay --set <set> --runner opencode --context-limit 1048576 --lookup-clone <gsd-core clone with PR heads> --model-url http://127.0.0.1:11234/v1 --repo-dir <scratch repo> --trusted-ref main --home <scratch home>`.
- Review ran with repository context: whole changed files inline (not the patch alone), read-only head checkout under `./repo`, tools `read`, `glob`, `grep` (`packages/warden/src/review/slice.ts:55`). Triage ran with no tools and no repository context.

## 2. Result (replay's own totals)

| Measure | Result | Bar | Met |
|---|---|---|---|
| Blocking-finding agreement | 19 of 50 (38%) | 90% | no |
| Triage agreement | 18 of 30 (60%) | 90% | no |
| Blocking findings assessed | 14 | at least 10 | yes |
| Accepted rate | 100% (60 of 60) | 90% | yes |
| Known defects found (recall) | 9 of 14 | none set | |
| Findings agreed (finding precision) | 19 of 45 | none set | |
| Off-diff findings (beside the gate) | 7 | | |

Qualified: false. Reasons from the report: blocking agreement 19 of 50, triage agreement 18 of 30, both below 90%. Activation not performed. Numbers-only file: `proof/p7/results/qwen4-replay-2026-12-06.json`.

For reference, the 2026-11-28 run (14 of 33 = 42% blocking, 14 of 32 = 44% triage, 86% accepted; `REPLAY-QUALIFICATION-2026-11-28.md`) and the 2026-12-05 run on the earlier 64-case set (28 of 79, 17 of 32; `QWEN4-BASELINE-REPLAY-2026-12-05.md`) are on different case sets (this set drops 8 cases and adds 4 issues), so the totals differ in denominator; section 4 compares only cases present in both.

### Failure modes, kept apart from wrong answers

- **No case ended rejected or stopped** (0 of 60), against 9 of 64 rejected on 2026-11-28.
- **Retries on malformed or off-schema replies:** 75 triage sessions ran for 30 triage cases (45 extra). Six cases needed more than one attempt: issue-73 (2), issue-3241 (3), issue-5494 (3), issue-5857 (4), issue-3534 (18), issue-5560 (21). Attempts are not capped (`packages/warden/src/config/defaults.ts:27-28`). The report records attempts but not each attempt's rejection reason or finish reason, so the split between unparseable JSON and schema misfit is **unknown** for this run; the trace sink that records a rejected reply (`OpenCodeTrace` `reply-rejected`, `packages/warden/src/runner/opencode.ts`) was not enabled. Review: 30 of 30 sessions completed, 1 attempt each.
- **Wrong answers (accepted, scored a miss):** triage 12 of 30; review 30 cases, 14 with a known defect of which 9 found.

### Per-case results

Review, known defect (14): found pr-2031, pr-3091, pr-366, pr-3656, pr-4228, pr-4230, pr-585, pr-1499, pr-85. Missed: pr-482 (1 finding, off the defect), pr-4021 (1 finding, off the defect), pr-5363 (2 findings, off the defect), pr-5685 (no finding), pr-6074 (no finding).
Review, clean (16): no finding on pr-1130, pr-1546, pr-1621, pr-1552, pr-3317, pr-3396, pr-3935, pr-4048, pr-4534, pr-4684 (10). At least one finding on pr-577 (3), pr-4062 (3), pr-848 (1), pr-2023 (1), pr-4006 (1), pr-4420 (1) (6; all are nit or minor severity).
Triage (30), matched 18: 4869, 5004, 5189, 5321, 5553, 5726, 5857, 5960 (bug), 2856, 3241, 3534, 4039, 4521, 1451, 2613 (feature-proposal), 2167, 2052, 3580 (needs-info). Not matched 12: 5061 and 5451 (expected bug, got feature-proposal); 73 (expected feature-proposal, got not-actionable); 5560 (expected feature-proposal, got not-actionable); 2696, 3340, 4884, 5494 (expected not-actionable, got likely-bug); 4027 (expected not-actionable, got feature-proposal); 1650 and 47 (expected needs-info, got likely-bug); 3553 (expected needs-info, got feature-proposal).

## 3. Per-task timings (replay's measured block, wall time per session)

| Task | Sessions | Wall s median | p95 | max | Model turns median / p95 / max | Tool calls median / p95 / max | Input tokens per turn median / p95 / max | Output tokens per turn median / p95 / max |
|---|---|---|---|---|---|---|---|---|
| Review | 30 | 426 | 952 | 1085 | 27 / 43 / 45 | 44 / 63 / 67 | 29845 / 196760 / 519513 | 6130 / 20279 / 20779 |
| Triage | 75 (30 cases) | 38 | 61 | 91 | 2 / 2 / 2 | 0 / 0 / 0 | 1953 / 2618 / 3027 | 3220 / 4930 / 9669 |

Per-case wall time including all attempts: review median 434 s (min 175 s, max 1088 s); triage median 45 s, max 833 s (issue-5560, 21 attempts). No session hit a budget (none set). 2026-11-28 per-case wall time, same report fields: review median 35 s, triage median 14 s.

## 4. Case-by-case comparison with 2026-11-28

Matched by id against `replay/report-2026-11-28T04-13-20-472Z.json` (the report cited in `REPLAY-QUALIFICATION-2026-11-28.md`). In both: 54 cases (26 issues, 28 PRs). Only in the 2026-11-28 set (dropped by the decisions): issues 1697, 1989, 216, 381, 3993, 646; PRs 3107, 3140. Only in this set: issues 2052, 3553, 3580, 47. "Right" below means a triage label match, or a review with the known defect found (if any) and no false finding.

- Right then, right now: 22. Wrong then, wrong now: 18.
- **Right then, wrong now (9):** issue-5560; pr-366, pr-577, pr-848, pr-2023, pr-4006, pr-4062, pr-4420, pr-6074.
- **Wrong then, right now (7):** issue-2613, issue-3534, issue-5004, pr-1552 (all four were format rejections then); pr-85, pr-3091, pr-4048.
- Also changed but wrong both times: pr-1499 and pr-4228 (miss then, defect found now, still with false findings); pr-482 and issue-2696 (rejected then, scored wrong now).

### What differs in Warden's prompt and harness (the recorded 2026-11-28 run was at commit `fc259af`)

The saved reports hold findings and labels, not prompts or raw replies; the 2026-11-28 prompts and replies are **not recoverable** (no trace was kept), so prompt text for that run is read from `git show fc259af:...` and the case-level replies are the structured results in the two reports.

Review, differences shown by the code:

1. **Repository tools and head checkout.** Then: `tools: { allow: ['read'] }`, no `./repo` (`git show fc259af:packages/warden/src/review/slice.ts:123`, no `--lookup-clone`). Now: `read`, `glob`, `grep` over a head checkout (`review/slice.ts:55,228`), whole changed files inline (`review/prompt.ts:36-38`, `files: {whole: N}` in each session). Shown effect: sessions went from 5 to 125 s with 0 or few findings to 175 to 1088 s with 27 turns and 44 tool calls median. Cases that went from missed to found cite code outside the diff: pr-1499 found its defect through a gitignored-artifact dependency in another file, pr-4228 through a repo-wide search for `TDD_APPLICABLE`. Whether the whole-file view or the tools produced each gain is **unknown** (not separated).
2. **Nits are findings.** The old method sentence said "Do not comment on style, naming, formatting or taste; a clean change should get 'no findings'. Prefer precision to volume: at most 5 findings" (`fc259af:review/prompt.ts:13`). The current method says problems of style, naming, formatting or clarity are findings too, at severity `nit` (`review/rules.ts:22`, comment at `rules.ts:19` cites an owner ruling), and `real-defects` asks for defects "in code they affect" (`rules.ts:15`). Shown effect: clean PRs pr-2023 (1 nit), pr-577 (1 minor, 2 nit), pr-4062 (1 minor, 2 nit), pr-4006 (1 minor), pr-4420 (1 nit), pr-848 (1 minor, doc file outside the diff) went from no finding to a scored false positive. The case labels say "clean"; all six findings are nit or minor severity. Whether the replay should count a `nit` as a false positive on a clean case is a conflict between the owner ruling and the scorer, not decided here.
3. **Output contract.** Old schema capped findings at 50 and rationale at 2000 chars with a prompt limit of 600 (`fc259af:review/schema.ts:13,17`); the prompt limits sentence and "at most 5 findings" are gone, and `finding-order` says "List every finding" (`rules.ts:26`). Findings per review now median 1, max 6, versus max 5 before. Shown effect on false positives: pr-4228 6 findings (4 false), pr-585 6 findings (3 false), pr-4230 4 (2 false). Causal share **unknown**.
4. **Line numbers.** Now every added or unchanged patch line carries its new-file line number (`numberPatch`, `review/findings.ts:11`; rule `line-in-new-file`, `rules.ts:27`); then the raw patch was given. No case in the table above changed because of a line-number miss that the reports show; effect **unknown**.
5. **Harness limits removed.** Then: output limit 32768 and prompt limit 60000 chars (`fc259af:runner/opencode.ts:91`, error at `:185`); now unset (`opencode.ts`, `maxPromptChars` only when given). Prompt chars now reach 1515689 (max). No review in this run was rejected for size.
6. **pr-6074 (found then, missed now), pr-4021, pr-5363, pr-5685 (missed both times).** pr-6074: now 0 findings after 38 tool calls on one whole file; the old hit's rationale argued the premise of the change was wrong at the cited line. The reply text for either run is not available, so why the 2026-12-06 session reported nothing is **unknown**. For pr-4021 and pr-5363 the sessions raised findings on other lines (comments and tests) and none on the defect line; cause **unknown**.

Triage, differences shown by the code:

7. **Outcome-selection text is unchanged.** The five outcome definitions and the "Do not default to likely-bug or feature-proposal" sentence moved from `fc259af:triage/slice.ts` into `triage/rules.ts:21-34` with the same wording. The same eight triage cases are wrong in both runs (1650, 3340, 4027, 4884, 5061, 5451, 5494, 73; issue-2696 was rejected then and is wrong now), and 4 of them (1650, 3340, 4884, 5494) were labelled `likely-bug` by the model where history says not-actionable or needs-info. No prompt change explains these; the model gets only the issue title, body and comments and no tools (`triage/slice.ts:91`). Whether history labels are right is not established.
8. **Output limits and schema.** The old prompt told the model "summary at most 2 sentences and 400 characters, 5 questions, 10 evidence items" and the schema rejected longer replies (`fc259af:triage/schema.ts`); both are removed (`triage/schema.ts`), and a "Diagnostic method" paragraph was added (`triage/slice.ts`). Shown effect: the format rejections of issues 2613, 5004, 2696 and 3534 no longer end rejected; 2613, 5004, 3534 now match, 2696 is accepted but wrong.
9. **Retries now unbounded.** Attempts have no cap (`config/defaults.ts:27-28`); then a rejected reply stopped the case. issue-5560 was right in 2026-11-28 and wrong now after 21 attempts; issue-3534 took 18 attempts and ended right. The per-attempt reasons are **unknown** (no trace).

## 5. Changes the evidence supports (no change made in this PR)

Priority order, by number of cases the shown evidence touches:

1. **Reconcile nit findings with the clean-PR scoring** (6 cases, items 2 above). Either the review prompt keeps asking for nits and the scorer needs to treat nit-only findings on a `clean` case separately from blocking ones, or the prompt rule changes. This is an owner ruling versus scorer decision; the evidence shows the conflict, not the answer.
2. **Record every rejected reply in replay** (6 triage cases with retries, 45 extra sessions, one 21-attempt case). Turn on the existing `reply-rejected` trace in the replay command and keep per-attempt reason and finish reason in the report, so the next run can separate unparseable JSON, truncated JSON and schema misfit. Without it the malformed-JSON failure mode cannot be attributed. Also measure the opt-in `json_schema` mode (`QWEN4-INTERACTION-PROFILE.md`) on the same set.
3. **Keep a trace of each case's prompt and final reply in replay** (every "unknown" in section 4: pr-6074, pr-4021, pr-5363, pr-5685, the line-number question). The 2026-11-28 prompts cannot be recovered, so comparisons across harness versions are limited to code and structured results.
4. **Triage: the model labels not-actionable and needs-info items as `likely-bug`** (6 cases: 2696, 3340, 4884, 5494, 1650, 47). The wording is unchanged since 2026-11-28 so a rewording would be a new experiment; the supported change is to give triage evidence it lacks (issue-time repository context, which issues in this set do not carry a revision for) and to re-measure. Check first whether those history labels are correct (owner review of the decisions file).
5. **Separate whole-file view from tools in an A/B** (items 1 and 3 above): same set, tools off versus on, so the 9 cases that moved can be attributed. Review wall time is now a median of 426 s per PR against 35 s; that cost needs the owner's judgment against the gain (7 cases right now that were wrong, 9 the other way).

No numeric caps are proposed.

## 6. Not verified

- Run-to-run variance (one run only).
- Whether the 9 right-to-wrong and 7 wrong-to-right cases are due to the harness change or to run-to-run variation: the same model, one run each, so noise is not excluded.
- Per-attempt rejection reasons and finish reasons (not recorded).
- Whether the history labels or `mustFind` ranges in the set are correct: they are agent-decided and unreviewed by the owner.
