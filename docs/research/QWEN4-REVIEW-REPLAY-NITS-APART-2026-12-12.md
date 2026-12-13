# Review replay with nits on clean cases reported apart: first figure (issue #112, D10)

**Domain:** One recorded review replay of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the 30 curated PR cases, the first since the replay report began showing nits on clean cases apart (PR 359, owner ruling of 2026-12-12, [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md)).
**Run:** 2026-12-12 21:21 UTC to 2026-12-13 01:48 UTC, one run, nothing else started by the agent on the model server.
**Confidence:** HIGH for the counts (read from the replay report). LOW for any comparison with earlier runs: one run, and no run-to-run variation has been measured for review.

> **Result: blocking-finding agreement is 20 of 50 (40%), the gate figure, which counts every nit. With the 11 nit findings on clean cases left out it is 20 of 39 (51%). Both are below the 90% bar. Not qualified, and nothing here claims qualification.** Six of the 16 clean PRs carried nits only. Nobody has judged whether those 11 nits are correct.

## 1. Setup

- Set: the 30 review cases of the agent-decided set (`ownerReviewed: false`), 14 with one known defect and 16 expected clean, taken from the set file rebuilt on 2026-12-12 (SHA256 `d36973fa…`; the review-only file used: `58f55117998f747d1add1a413b04dabb30065d9980bd375bc74912834e73b698`). The 30 case ids are those of the [2026-12-06 run](QWEN4-REPLAY-112-AGENT-DECIDED-SET-2026-12-06.md). The rebuilt file's checksum is not that run's, so equal case content is not shown by checksum. Validation with the lookup clone: 30 counted, 0 rejected.
- Code: `main` at `29ef635` plus one local commit that sets the pool to Qwen4 with effort `high` (never pushed). `.github/warden.yml` on `main` is unchanged.
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, runner OpenCode 2.4.1, Chat Completions, `--context-limit 1048576`. The endpoint reports no version or digest. Server process started 2026-12-12 07:42 local time.
- Review ran as live: whole changed files inline, read-only head checkout, tools `read`, `glob`, `grep`.
- Numbers-only file: `proof/p7/results/qwen4-review-nits-apart-2026-12-12.json`.

## 2. Result

| Measure | Result | Bar |
|---|---|---|
| Blocking-finding agreement (gate figure, nits counted) | 20 of 50 (40%) | 90% |
| The same with nits on clean cases left out | 20 of 39 (51%) | none set; reported beside the gate |
| Nit findings on clean cases | 11, on 7 of 16 clean cases | |
| Clean cases with nits only | 6 of 16 | |
| Clean cases with no finding | 7 of 16 | |
| Clean cases with a finding above nit | 3 of 16 (each `minor`) | |
| Known defects found | 9 of 14 | none set |
| Findings agreed (finding precision) | 20 of 45 | none set |
| Results accepted | 30 of 30, one attempt each | 90% |
| Off-diff findings | 9 | |

Findings by severity: 22 `nit`, 17 `minor`, 5 `major`, 1 `blocker`. Of the 25 findings scored as false positives, 18 are `nit` (11 on clean cases, 7 on defect cases) and 7 are `minor`.

Cost: 712 model turns and 1,167 tool calls in 30 sessions; session wall time 15,871 s in total, median 412 s, longest 1,180 s. Ten replies were rejected and repaired inside their session, one in each of 10 cases; no attempt was rejected.

## 3. Against the 2026-12-06 run

The same nine defects were found and the same five missed (pr-482, pr-5685, pr-4021, pr-5363, pr-6074). Agreement was 19 of 50 then and 20 of 50 now; false positives 26 then and 25 now. Twenty of the 30 cases differ in their number of findings. The two runs differ in code, effort setting and server process, and no repeat of one configuration exists for review, so the difference of one is not evidence of a change.

## 4. The nits on clean cases

| Case | Nits | What they point at |
|---|---|---|
| pr-1621 | 1 | a module header that the change makes untrue |
| pr-577 | 3 (and 1 `minor`) | a JSDoc list the change leaves out of date; unused imports in a new test; quote style in a new test |
| pr-4048 | 2 | an agent count in a changeset and in a test comment |
| pr-4062 | 2 | a test socket with no error handler; an undocumented option |
| pr-2023 | 1 | a new comment that misdescribes the code |
| pr-3317 | 1 | an example labelled as the actual test that differs from it |
| pr-4684 | 1 | documentation of an allowlist the change deletes |

Eight of the 11 are about a comment or a document that the change leaves untrue or incomplete; the other three are unused imports, quote style and a missing error handler, each in a test. **Whether each is correct is unknown**: nobody has checked them against the PRs. Until that is done, the figure with nits left out says only what agreement would be if all 11 were ignored, not that they are acceptable.

## 5. What is not shown

- Run-to-run variation for review. One run per configuration exists.
- Whether the 11 nits, or the three `minor` findings on clean cases, are real problems.
- Whether the set's `clean` labels would survive owner review (`ownerReviewed: false`).
