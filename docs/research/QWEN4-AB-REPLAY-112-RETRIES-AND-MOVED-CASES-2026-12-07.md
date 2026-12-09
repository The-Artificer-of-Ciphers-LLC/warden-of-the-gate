# Qwen4 recorded replay, tools on versus off: retries, moved cases and nit findings (issue #112)

**Domain:** Two recorded replays of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the same 60-case agent-decided set as the 2026-12-06 baseline, read case by case to find what in Warden's prompts and harness explains (a) the triage cases that needed retries, (b) the cases that moved between the 2026-11-28 and 2026-12-06 runs, and (c) the review findings on clean PRs.
**Run:** 2026-12-07, two arms run at the same time against the one model server; arm A took 8 h 44 min and arm B 7 h 46 min by the command's own timer.
**Confidence:** HIGH for the counts (read from the reports and the per-case trace files). LOW for causes of case-level flips: one run per arm, and the same-configuration arm does not reproduce the 2026-12-06 outcomes on 13 of 60 cases (section 3).

> **Status: measurement only. Not qualified, and nothing here claims qualification.** The set is agent-decided (`ownerReviewed: false`). No prompt, rule, label, setting or code was changed. Numbers and ids only: the traces (prompts, raw replies, third-party text) stay in the instance's replay directory outside the repository. Part of #112.

## 1. Setup

- Harness: `main` at a452e69 (PR 285, opt-in recording, is in). The 2026-12-06 baseline run ended at 19:19 on 12-06 after 17895 s; the only source commits on `main` after 12:55 that day are PR 285's (`bf9cefe`, recording only) and, if the baseline started before its merge, `5165565` (W-21 interdiff, touches `review/slice.ts`). Exact code parity of arm A with the baseline is therefore not shown.
- Set: rebuilt with `proof/p7/build-set.ts` and `proof/p7/decisions.proposed.json`, SHA256 `5ee6e613ad16115cc4cf51e17a5d4381657442c35befe9f803f402d660e49e41` (same as the baseline). 30 review and 30 triage cases.
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, `--context-limit 1048576` (the server's `context_length`). Configuration key of both reports: `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit | opencode 2.x | effort unset | sampling unset | structured-output prompt-only`, digest `240517d5...bc29`, identical in both arms. No output limit, no attempt cap, no budgets (`maxAttempts: null`, `schemaRepairRounds: 1`).
- Model selection: as in the baseline note, `warden replay` has no `--model` flag; both arms read the pool from a trusted ref whose `.github/warden.yml` differs from `main`'s in the one model line. The ref is a local scratch branch (`scratch/112-ab-policy`, never pushed or merged); `.github/warden.yml` in this change is untouched.
- **Arm A, current harness:** `--lookup-clone` given. Review gets every changed file whole at the head inline, a read-only head checkout under `./repo`, tools `read`, `glob`, `grep` (`review/slice.ts:55`).
- **Arm B, tools off, patch only:** `--lookup-clone` omitted. This switch already exists, so no code was added. Each file is given as its patch (`review/slice.ts:83`, reason shown in the file header: "no source for the file at the head was configured"), no `./repo`, tools `read` on the packet only (`REVIEW_PACKET_TOOLS`, `review/slice.ts:57`). Reports show `files 0 whole N patch` for every review. Because this is the only difference to arm A, arm B is **not** a byte copy of the 2026-11-28 prompt: the current method sentence (nits as findings), numbered patch lines, the output schema and the scorer are the same in both arms. Triage never had tools or a checkout, so the two arms ran the identical triage configuration: the triage A-versus-B comparison is a repeat of the same run.
- The two arms ran concurrently on one server, so wall times are not comparable with the sequential 2026-12-06 run; counts are not affected.
- Recording is on by default in this commit; each arm wrote `trace-<stamp>/<case>.json` (attempts, prompts, replies, rejection reasons). Per-case numbers: `proof/p7/results/qwen4-ab-2026-12-07.json`.

## 2. Agreement per arm

| Measure | 2026-12-06 | Arm A (tools, whole files) | Arm B (patch only) | Bar |
|---|---|---|---|---|
| Blocking-finding agreement | 19 of 50 (38%) | 18 of 47 (38%) | 22 of 51 (43%) | 90% |
| Triage agreement | 18 of 30 (60%) | 18 of 30 (60%) | 18 of 30 (60%) | 90% |
| Known defects found | 9 of 14 | 9 of 14 | 10 of 14 | none |
| Finding precision | 19 of 45 | 18 of 42 | 22 of 47 | none |
| Accepted rate | 60 of 60 | 60 of 60 | 60 of 60 | 90% |
| Off-diff findings | 7 | 10 | 0 | |
| Triage sessions for 30 cases | 75 | 108 | 167 | |
| Review model turns / tool calls (median) | 27 / 44 | 22 / 42 | 6 / 10 | |
| Review prompt chars (median) | 97582 | 97582 | 9695 | |

Qualified: false in both arms (arm B additionally lists "named revisions were not verified against a local clone"). Review sessions: 30 of 30 completed in one attempt in both arms.

## 3. Noise: does arm A reproduce the 2026-12-06 outcomes?

"Right" is the baseline note's definition: a triage label match, or a review that found its known defect (if any) with no false finding. The same function applied to `proof/p7/results/qwen4-replay-2026-12-06.json` reproduces that file's own `right` field on all 60 cases.

| Comparison (same right/wrong) | Triage (30) | Review (30) |
|---|---|---|
| Arm A against 2026-12-06 (same configuration) | 26 | 21 |
| Arm B against 2026-12-06 | 26 (same triage run as A) | 24 |
| Arm A against arm B | 30 | 19 |

- Same configuration, three separate runs, yet **13 of 60 cases flip** between 2026-12-06 and arm A: triage issue-4521, 5560, 1650, 3580; review pr-85, 3091, 366, 4006, 4048, 3396, 4062, 1130, 4684. The tools/whole-file difference (arm A against arm B) flips 11 of 30 reviews, not more than the 9 that flip with no change at all. At this sample size the switch shows no separable effect on pass or fail.
- Triage is a special case: arms A and B agree on all 30 right/wrong results with identical configuration, and both differ from 2026-12-06 on the same four cases (4521 and 3580 right then wrong; 5560 and 1650 wrong then right). A shared difference of that kind is not what independent sampling noise would be expected to give, but the evidence does not show the cause. **Unknown** (not tested: the server's state on 12-06, two clients at once on 12-07, the code difference in section 1).
- Defects found by all three runs: pr-2031, 3656, 585, 85, 3091, 366, 4230 (7 of 14). Only with tools and whole files (2026-12-06 and A, not B): pr-1499. Only patch-only (B, not 2026-12-06 or A): pr-5685, 5363. pr-4228: 2026-12-06 and B, not A. pr-6074: A only. Missed by all three: pr-482, 4021. The baseline note's two examples of a gain from tools (pr-1499, pr-4228) do not both repeat: pr-1499 does (A found it, B did not), pr-4228 does not (A missed it, B found it).

## 4. (a) Triage retries: what the attempts were rejected for

All 108 attempts of arm A and 167 of arm B, read from the trace files. A **whole attempt** is rejected after the one repair round (`schemaRepairRounds: 1`); a rejected **first reply** is repaired inside the same attempt.

| | Arm A | Arm B |
|---|---|---|
| Attempts | 108 | 167 |
| Accepted | 30 | 30 |
| Rejected after repair: cites a prior decision no one was shown | 73 | 126 |
| Rejected after repair: schema misfit | 5 | 11 |
| Rejected after repair: unparseable JSON | 0 | 0 |
| Attempts whose first reply was rejected (repaired in the same attempt) | 58 | 104 |
| ... of which the repair round gave a valid reply | 53 | 93 |
| First replies unparseable (all: missing final `}`, finish reason `stop`) | 25 | 49 |
| First replies schema misfit | 33 | 55 |

### Cause 1, the prior-decision rule (73 of 78 rejected attempts in A, 126 of 137 in B)

Every one of these attempts carries an evidence item of kind `prior-decision` while the session was shown no prior decision, which rejects the whole result (`incomplete:cites prior decision "<first word of the detail>", but no prior decision was shown for this item`). What produces it, in prompt and code order:

1. The JSON Schema appended to every triage prompt lists the kind: `"kind":{"enum":["reporter-claim","citation","observation","prior-decision"]}` (`triage/schema.ts:21`, appended by `runner/agent-runner.ts:61`). In all 60 first prompts of each arm it is the only place the word "prior" occurs outside the issue's own text (checked in the traces).
2. The rule that restricts it has no prompt sentence: `prior-decision-cited` has `text: null` (`triage/rules.ts:38-39`); the paragraph that says "cite only ids shown in the block" (`retro/prior.ts:25-29`) is added only when the item has recorded decisions (`triage/slice.ts:88-89`).
3. The check takes the first word of the evidence detail as a decision id (`retro/prior.ts:36`, `priorIdOf`) and rejects any id not shown (`retro/prior.ts:31-34`, called from `triage/rules.ts:39` via `incomplete`, `triage/slice.ts:96`). The first words seen are ordinary words and ADR numbers, never `d<N>`.
4. The reason never goes back to the model: the next attempt is a fresh session (`triage/slice.ts:79`, `fail`) with the same prompt, and attempts have no cap (`config/defaults.ts:28`, `replay/replay.ts:219`). The first prompt hash is the same in all 53 attempts of issue-5560, all 11 of issue-3534 and all 10 of issue-3241 (arm A).
5. What the model wrote: the issue text itself states a maintainer approval, a plan membership or an ADR, and the reply files that as `prior-decision` evidence. Of the 73 (A) and 126 (B) rejected replies, 71 and 124 already had a label that the case accepts (feature-proposal in 72 and 125); so the retries mostly discard correct answers and cost time. Where they changed a label in these runs: issue-4521 in arm B, two feature-proposal replies rejected, then not-actionable accepted (arm A answered not-actionable on its first attempt, so there the rule was not involved).

Per-attempt reasons for the retried cases (P = prior-decision rejection, S = schema misfit after repair, ok = accepted; order is attempt order):

| Case | 2026-12-06 attempts | Arm A | Arm B |
|---|---|---|---|
| issue-5560 | 21 | 53: 52 P then ok | 45: 44 P then ok |
| issue-3534 | 18 | 11: 10 P then ok | 38: 35 P, 2 S, ok |
| issue-3241 | 3 | 10: P P S P P P P P P ok | 49: 44 P, 4 S, ok |
| issue-5857 | 4 | 2: S ok | 1: ok |
| issue-5494 | 3 | 1: ok | 2: S ok |
| issue-73 | 2 | 2: P ok | 1: ok |

Cases that retried in this run and not on 2026-12-06 (one attempt then): issue-5061 (A and B, P), 4039 (A, P), 4521 (B, 2 P), 5004, 5189, 5451 (A, S each), 4884 and 5960 (B, 2 S each). The 2026-12-06 reasons for its own retries are not recorded, so "the same cause on that day" is **unknown**; seven cases (issue-73, 3241, 3534, 4039, 4521, 5061, 5560) had a prior-decision rejection in A or B.

### Cause 2, schema misfit of fields the outcome does not use (first replies in 33 of 108 A attempts and 55 of 167 B attempts)

The reply fills a field the chosen outcome has no use for with a value the schema refuses: `"escalation"` as an empty string (`triage/schema.ts:25`, `escalation: str`, `minLength: 1`; named in 21 of A's 38 and 46 of B's 66 schema errors, all rounds) or `"proposal"` as null (`triage/schema.ts:23`, must be an object; 8 and 12 errors). The prompt gives no sentence that unused fields are to be omitted. The repair prompt (`runner/agent-runner.ts:84-85`) fixed 53 of 58 (A) and 93 of 104 (B); the rest are the S entries above.

### Cause 3, unparseable JSON (25 of A's and 49 of B's first replies)

24 of 25 (A) and 48 of 49 (B) end without the final `}` ("unclosed 1, missing '}' at end"); the other two are a misplaced comma and a mismatched bracket. Every rejected reply has finish reason `stop`, so not truncation by length. The repair prompt (`runner/agent-runner.ts:86-87`) fixed every one within the same attempt: 0 whole attempts were rejected as unparseable in either arm. This is the known Qwen4 missing-brace failure; with the repair round it costs a turn and no whole attempt. Whether `json_schema` mode would remove it is unmeasured.

## 5. (b) Cases that moved between 2026-11-28 and 2026-12-06

"Reproduces" means the arm gives the same right/wrong as that run. 2026-11-28 per-case results are those in the baseline note (no trace was kept then). Right then, wrong on 2026-12-06 (9):

| Case | 12-06 | A | B | Evidence |
|---|---|---|---|---|
| issue-5560 | wrong (not-actionable after 21 attempts) | right | right | Both arms: all 52 (A) and all 44 (B) rejected replies had the expected label (section 4) and the accepted one is the first that avoids the `prior-decision` kind. Neither arm produced the 12-06 label in 98 attempts. How the 12-06 draw came out is unknown. |
| pr-366 | wrong (1 false finding) | right | right | Not reproducible with A or B. |
| pr-848 | wrong (1 minor finding on a doc file, off the diff) | wrong | right | Patch-only gave no finding. A reproduces 12-06, B reproduces 11-28. |
| pr-4006 | wrong (1 minor) | right | wrong | A reproduces 11-28, B reproduces 12-06. |
| pr-4062 | wrong (3) | right | wrong | A reproduces 11-28, B reproduces 12-06. |
| pr-577 | wrong (3) | wrong | wrong | Findings in all three runs (nit and minor). |
| pr-2023 | wrong (1 nit) | wrong | wrong | Findings in all three runs. |
| pr-4420 | wrong (1 nit) | wrong | wrong | Findings in all three runs. |
| pr-6074 | wrong (missed) | found, with 1 false finding | missed | Defect found only by A. Counts as wrong for A (false finding). |

Wrong then, right on 2026-12-06 (7):

| Case | 12-06 | A | B | Evidence |
|---|---|---|---|---|
| issue-2613, 3534, 5004, pr-1552 | right | right | right | The 11-28 failures were format rejections; with the length limits removed they are right in all three runs (A attempts 1, 11, 2; B 1, 38, 1). |
| pr-3091 | right | wrong (1 false finding) | wrong (1 false finding) | Defect found in all three; the false finding is new in both arms. |
| pr-4048 | right | wrong (2 nits) | right | |
| pr-85 | right | wrong (1 false finding) | right | |

Of the 16 moved cases, arm A repeats the 12-06 right/wrong on 9 and arm B on 12. Four of the nine right-then-wrong cases are right in arm A with no change to the harness (issue-5560, pr-366, pr-4006, pr-4062); three are right in arm B (issue-5560, pr-366, pr-848). pr-577, 2023 and 4420 are wrong in 12-06, A and B alike, so they do not move with the tools switch. What is **shown**: the tools/whole-file switch does not account for the 9 regressions as a group. What is **not shown**: a cause for any single flip other than issue-5560's retry mechanism; the nit sentence (section 6) is shared by both arms, so these A/B runs cannot test it.

## 6. (c) Review nit findings against clean-PR scoring

Prompt source: the review method sentence ends "Problems of style, naming, formatting or clarity are findings too, at severity "nit": name the line and what to change. ... a clean change gets "no findings"." (`review/rules.ts:22`, comment at `:21` cites the owner ruling), and `real-defects` asks for defects "in the changed lines or in code they affect (a caller it breaks, a test it makes wrong, ...)" (`review/rules.ts:15`). Scorer: every finding outside the case's `mustFind` and verified-real ranges is a false positive, whatever its severity (`replay/replay.ts:93`), and a review passes only with none (`replay/replay.ts:99`).

| | 2026-12-06 | Arm A | Arm B |
|---|---|---|---|
| Clean PRs (of 16) with at least one finding | 6 | 8 | 7 |
| ... with a finding above nit severity | not recorded | 5 | 5 |
| Findings on clean PRs by severity | not recorded | 7 nit, 5 minor | 8 nit, 5 minor |
| False positives, all review cases | 26 (of 45 findings) | 24 (of 42), of which 16 nit-severity | 25 (of 47), of which 12 nit-severity |
| Clean PRs that would pass if nit-severity findings were not scored (arithmetic on the report items, not a scorer run) | not recorded | 11 of 16 | 11 of 16 |

- pr-577, pr-2023 and pr-4420 carry findings in all three runs; pr-848, 4006 and 4062 in two of three.
- Of the 12 (A) and 13 (B) findings on clean PRs, 7 and 8 are severity nit; the other 5 per arm are severity minor. Which prompt sentence produced each minor finding is not shown by the traces.
- Whether the replay should count a `nit` as a false positive on a clean case is the conflict between the owner ruling and the scorer. The evidence shows it affects 3 of 16 clean PRs per arm (the ones with only nits). Whether removing the sentence would remove those nits is **unknown**: no arm omits it, and the 2026-11-28 prompt, which had a "do not comment on style" sentence, is not recoverable.

## 7. What the evidence supports (no change made here)

Priority order by cases touched; each is a separate experiment and none is applied:

1. **Triage prior-decision kind** (section 4, cause 1): 199 whole-attempt rejections of 275 attempts, on 7 cases, one case at 53 attempts. The supported fixes are all in Warden, not the model: do not offer `prior-decision` in the schema when no decision is shown, or state its condition in the prompt, or give the rejection reason back to the model. Measure retries and labels before and after on the same set.
2. **Triage unused fields** (cause 2): state in the prompt that fields the outcome does not use are omitted, or relax `minLength` on `escalation` and the type of `proposal`; the repair round already fixes most of it.
3. **Nits against the scorer** (section 6): an owner ruling and scorer decision, not a measurement.
4. **Variance first**: before attributing any single flip, repeat arm A at least once more; section 3 shows 13 of 60 flips between identical configurations, and the triage flips shared by A and B are unexplained.
5. **Patch-only mode**: arm B sessions made 312 `read` calls in total (median 10 per review) on the packet's own files, 57 of them errors and 35 refused by the permission check; whether this matters for comparability with 2026-11-28 is unknown.

No numeric caps are proposed.

## 8. Not verified

- Run-to-run variance beyond these three runs; the cause of the shared A and B difference from 2026-12-06 on the four triage cases.
- Code parity of arm A with the 2026-12-06 run (section 1).
- Why 2026-12-06's issue-5560 ended on not-actionable (its 20 earlier attempts were not recorded).
- Whether history labels and `mustFind` ranges in the set are right (agent-decided, unreviewed by the owner).
- Whether removing the nit sentence would remove the nit findings; whether `json_schema` mode would remove the missing-brace replies.
- Time per session: the arms ran concurrently, so the wall times in the results file are not a cost comparison with 2026-12-06.
