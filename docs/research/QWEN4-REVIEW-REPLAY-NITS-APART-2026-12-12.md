# Review replay with nits on clean cases reported apart: first figure (issue #112, D10)

**Domain:** One recorded review replay of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the 30 curated PR cases, the first since the replay report began showing nits on clean cases apart (PR 359, owner ruling of 2026-12-12, [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md)).
**Run:** 2026-12-12 21:21 UTC to 2026-12-13 01:48 UTC, one run, nothing else started by the agent on the model server.
**Confidence:** HIGH for the counts (read from the replay report). LOW for any comparison with earlier runs: one run, and no run-to-run variation has been measured for review.

> **Result: blocking-finding agreement is 20 of 50 (40%), the gate figure, which counts every nit. With the 11 nit findings on clean cases left out it is 20 of 39 (51%). Both are below the 90% bar. Not qualified, and nothing here claims qualification.** Six of the 16 clean PRs carried nits only. All 11 nits were then checked against the code at each PR's head: each points at something that is there as described (section 4).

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

## 4. The nits on clean cases, checked against the code

Checked 2026-12-12 by reading each cited file at the PR's head revision in the lookup clone. **For all 11, the thing the nit points at is in the code as described.** None is a false statement about the code. Whether the maintainer wants such a point raised on a PR is an owner judgement and is not decided here.

| Case | Nit | What was read at the head | Holds |
|---|---|---|---|
| pr-1621 | Module header says "No behavior change ... no new IO" | Header lines 19 to 20 say so; the change adds a branch at lines 257 to 272 that calls `existsSync` and returns a different path | yes |
| pr-577 | JSDoc precedence list omits the manifest fallback | The list at lines 1824 to 1830 names config only; lines 1858 to 1864 and 1895 to 1898 fall back to the manifest | yes |
| pr-577 | Unused `path` and `CONFIG_DEFAULTS` in the new test | Each name occurs only on its own import line (7 and 9) | yes |
| pr-577 | New test uses double quotes | 50 double and 2 single quote characters; the two neighbouring files named have 997 and 164 single against 48 and 25 double; `AGENTS.md` line 27 says to match the existing style | yes |
| pr-4048 | Changeset says "34-agent fleet" | `agents/` holds 35 `gsd-*.md` files at the head | yes |
| pr-4048 | Test comment says "the other 33" | Line 253 says so; with 35 agents the others number 34 | yes |
| pr-4062 | Socket test has no error listener and creates its temp root before `try` | Lines 713 to 716: `mkdtempSync`, then `listen` with only a success callback, then `try` | yes |
| pr-4062 | New `opts.root` missing from the JSDoc | `@param` at line 202 lists `mode` and `warn`; `opts.root` is read at line 218 | yes |
| pr-2023 | New comment says non-finite values reach "the JSON branch (which rejects them)" and that per-key validators reject them | The JSON branch at lines 595 to 597 runs only for values starting with `[` or `{` and keeps the string on a parse failure; the validator shown for non-finite values is `context_window` (lines 620 to 624) | yes |
| pr-3317 | Example labelled "the actual fixed test" differs from the test | The test at `tests/worktree-safety.test.cjs` lines 138 to 152 has a `try`/`catch` and a `threw` assertion that the document's block leaves out | yes |
| pr-4684 | Rule file still describes the deleted allowlist | The allowlist file is gone at the head; the rule's header (lines 52 to 61), schema (line 77) and message (lines 93 to 95) still name it | yes |

Not checked, because each would need running code or reading the whole repository: the failure the pr-4062 nit predicts for a long temp path; the pr-2023 nit's statement that other numeric keys accept `Infinity` with exit 0; the pr-577 nit's "every other file under tests/" (two files were read); the other three places the pr-4048 nit cites for the count of 35.

What this changes: the 11 false positives the scorer counts on clean cases are true observations about the PRs. On these 11 the scorer therefore measures disagreement with the set's `clean` label, not a wrong statement by the model. How the label treats points of this size is not recorded in the set (`ownerReviewed: false`).

## 5. The three `minor` findings on clean cases, checked against the code

Checked 2026-12-13 the same way. **For all three, the text or code the finding cites is there as described.** For two of them, whether it amounts to a problem is not settled by reading.

| Case | Finding | What was read at the head | Holds |
|---|---|---|---|
| pr-577 | The change makes the runtime effort resolver fall back to the manifest's `agent_overrides`; the install-time resolver, documented as using the same precedence chain, does not | The change adds the fallback at `core.cjs` lines 1858 to 1864. `bin/install.js` `resolveInstallTimeEffort` (lines 1529 to 1572) reads `agent_overrides` from the config only, and `_getGsdEffortCatalog` (lines 156 to 199) takes only tier defaults and the default from the manifest. Its header (lines 1514 to 1516) says "the same precedence chain" | yes, as a difference in the code. The manifest's `agent_overrides` is `{}` at the head, so the two resolvers give the same answer with the shipped manifest; the divergence the finding describes needs an entry there |
| pr-3396 | The new test name cites #3321, which the repository already attributes to a different bug | The new test at line 134 is named "... (#3321)". `tests/verifier-behavior-unverified.test.cjs` lines 133, 137 and 169 attribute #3321 to "gsd-verifier runs probes instead of trusting SUMMARY claims" | yes, both texts are there. **Whether it is a wrong citation is unknown:** the guard file's own header speaks of issue references from before a migration, so the two numbers may belong to different trackers. The issue itself was not looked up |
| pr-848 | `docs/branch-protection.md` still lists a size check that the change removes | Lines 13 to 15 list "size" among the required checks. The change deletes `.github/workflows/pr-gate.yml` and the `size-check` entry from both rulesets; a search of the head for `size-check`, `pr-gate`, `size/S` and `PR Gate` finds nothing | yes |

Two of the three (pr-577 and pr-848) are in files the PR does not touch. With these, 14 of the 14 findings on clean cases point at something present in the code; none is a false statement about it.

## 6. Owner ruling, 2026-12-14

Asked whether to keep the 14 findings as false positives, relabel the cases or mark the findings verified real, the owner answered "Mark them verified real". The 13 confirmed findings are now `verifiedReal` locations on their clean cases (`proof/p7/candidates/prs.json`, 19 ranges over 8 cases); pr-3396 is left out. Where a finding involves two places, such as a comment and the code it misdescribes, both are recorded, because the line the model cited is not kept in the committed results.

Scored against the same run, the expected figures are: gate 33 of 50 (66%, was 40%); nits on clean cases 0 (was 11); finding precision 33 of 45. These assume every one of the 13 findings falls inside its range. That is confirmed only by rebuilding the set and running the replay again; there is no command that rescores a saved report.

## 7. What is not shown

- Run-to-run variation for review. One run per configuration exists.
- Whether the maintainer wants the 14 findings on clean cases raised on a PR, and whether pr-3396's issue number is a wrong citation.
- Whether the set's `clean` labels would survive owner review (`ownerReviewed: false`).
