# Qwen4 baseline replay (64 cases), WP-9 step 1

**Domain:** The current runner's replay numbers on `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`, default effort and prompt-only structured output, before any A/B arm.
**Run:** 2026-12-05 to 2026-12-06. One run.
**Confidence:** HIGH for the numbers (copied from the replay's own output and saved report). LOW for generalising: one run, no variance measured, and the set has been seen by earlier runs (it is not an untouched holdout).

> **Status: measurement only.** No qualification is declared and no setting, label or rule was changed. The gate is computed by `warden status`; its output is quoted in section 5. This note is step 1 of WP-9 in the [MVP restart plan](../backlog/MVP-RESTART-PLAN-2026-12-05.md); steps 2 to 4 (json-schema A/B, effort A/B, ADR 0028 ladder) have not been run.

## 1. Setup

- Set: `gsd-core-maintainer-set`, 32 PR (review) and 32 issue (triage) cases, `synthetic: false`, curated by `trek-e`. Replay set SHA256 `a0bc5ab0a07660cdf0ee06a9fa075cdb2a0556a5510e39e44911343b67c8089d`. Built locally by `proof/p7/build-set.ts`; the file holds third-party text and is not in the repository.
- `--validate-only` with a lookup clone: 64 counted, 0 rejected, no unverified named revisions. The same 0 rejected by validation in the run.
- Model: `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`, endpoint `mlx-serve` (OpenAI chat completions), conformance check `ok` (context-window, models, minimal-request, tool-call pass; structured-output skipped because the profile does not ask for json-schema). Harness: OpenCode 2.4.1 (`harnessVersion`).
- Configuration key (manifest): `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit | opencode 2.x | effort unset | sampling unset | structured-output prompt-only`, digest `240517d55da45a6a7fe2a942ab0f91c3fd58a41278d0295127ab65a2f163bc29`.
- Execution manifest: file input `inline`, compaction `auto`, no context pack, no orientation, no `--require-repo-context`, context limit 1048576 (the server's `context_length`; recorded as a flag override), output limit null, max prompt chars null, sampling null (no client override), schema repair rounds 1, task budgets null (no finite limit), session attempts null.
- Model selection: `warden replay` has no `--model` flag; the model is the first `modelPool` entry of the trusted policy. The run used a scratch git repository (outside this repository) holding a copy of `.github/warden.yml` with the pool set to the Qwen4 id, selected with `--repo-dir` and `--trusted-ref main`. `.github/warden.yml` in this repository was not changed.
- Wall time: 16380 s (4 h 33 min) for the whole run, from the command's own timer.

## 2. Command

Run from the repository root (`packages/warden` built with `npm run build`); the paths are local scratch paths:

```sh
node packages/warden/dist/cli.js replay \
  --set ~/.warden/replay/gsd-core-maintainer-set.json \
  --runner opencode --context-limit 1048576 \
  --lookup-clone <scratch clone of gsd-core with the PR heads> \
  --model-url http://127.0.0.1:11234/v1 \
  --repo-dir <scratch repo whose warden.yml names the Qwen4 pool> --trusted-ref main \
  --home <scratch warden home, initialised with `warden setup`>
```

Source of the command: `packages/warden/src/commands/replay.ts` and `docs/replay-reference.md`. A first attempt with `--require-repo-context` stopped at once with `case issue-4869 has no valid repository revision` (triage issues carry no revision), so the flag was dropped. Two earlier attempts were blocked before any case ran (storage not initialised; then the server's `/v1/models` reply was not valid JSON). Neither produced a result.

## 3. Result (replay's own totals)

| Measure | Result | Bar | Met |
|---|---|---|---|
| Blocking-finding agreement | 28 of 79 (35.4%) | 90% | no |
| Triage agreement | 17 of 32 (53.1%) | 90% | no |
| Blocking findings assessed | 14 | at least 10 | yes |
| Critical cases detected | 0 of 0 | all | n/a: no case is flagged critical |
| Accepted rate | 100% (64 of 64) | 90% | yes |
| Known defects found (recall) | 10 of 14 | none set | |
| Findings agreed (finding precision) | 28 of 75 | none set | |
| False positives on a known defect's file, outside its hunk | 2 | | |
| Off-diff findings (beside the gate) | 12 | | |
| Findings dropped for citing a file not shown | 0 | | |

Qualified: false (the replay's own reasons are the two agreement lines). Activation: not performed.

For reference only, the 2026-11-28 baseline on a different model (`beamster/Qwen3.8-Flash-Next-Sushi-2bpw`, no lookup clone, no repair of schema misfits; see [REPLAY-QUALIFICATION-2026-11-28](REPLAY-QUALIFICATION-2026-11-28.md)) was 14 of 33 (42%) blocking agreement, 14 of 32 (44%) triage agreement and 86% accepted. The two runs differ in model, harness version, lookup clone and runner code, so this is not a model comparison.

### Outcomes per case

- All 64 cases ended `accepted`; none rejected, none stopped.
- Review (32 cases): 14 with a known defect, 18 clean.
  - Defect found (hits 1 of 1): pr-482, pr-2031, pr-3656, pr-4228, pr-585, pr-1499, pr-85, pr-3091, pr-366, pr-4230 (10).
  - Defect missed (hits 0 of 1): pr-5685, pr-4021, pr-5363, pr-6074 (4).
  - Clean PRs with no finding: pr-4006, pr-1621, pr-1552, pr-4420, pr-3396, pr-1130, pr-4534, pr-3935, pr-4684 (9 of 18).
  - Clean PRs with at least one finding: pr-3107 (4), pr-577 (4), pr-3140 (3), pr-4048 (2), pr-1546 (3), pr-4062 (3), pr-2023 (4), pr-848 (1), pr-3317 (1) (9 of 18).
  - Findings per accepted review: median 2, p95 7, max 7.
- Triage (32 cases): 17 matched the expected label, 15 did not. Matched issues: 4869, 5004, 5189, 5321, 5553, 5726, 5857, 5960, 2856, 3241, 3534, 4039, 5560, 1451, 2613, 3993, 2167. Not matched: 5061, 5451, 4521, 73, 646, 2696, 3340, 4027, 4884, 5494, 216, 381, 1650, 1697, 1989 (the label the model gave is in the saved report; the expected labels are the set's).

## 4. Repair rounds, finish reasons, sessions

- Attempts per case: all 32 review cases and 28 of 32 triage cases took 1 attempt; 2 triage cases took 2 (issue-5553, issue-5726) and 2 took 3 (issue-5857, issue-381). So 4 of 64 cases (6.3%), all triage, needed more than one attempt. Sessions measured: 32 review and 38 triage (the 6 extra triage sessions are those retries). The saved report does not say how much of each retry was the schema repair round and how much a fresh attempt; that split is **unknown**.
- Finish reasons: **not recorded** in the saved report (the plan's WP-1 diagnostics for finish reason and tokens were not part of this run's output). Unknown.
- Effort the server applied: **not recorded**; the key shows `effort unset`, so the client sent none. The Qwen4 note (2026-12-04) observed the server applying `high` on a direct request; that was not re-verified in this run, and what it applied here is unknown.
- Budgets: 0 of 32 review and 0 of 38 triage sessions hit a budget (none were set).
- Review sessions (n=32): model turns median 24, p95 46, max 50; tool calls median 43, p95 73, max 80; wall seconds median 415, p95 939, max 1275; prompt chars median 97371, p95 737229, max 1515478; input tokens per turn median 33054, p95 259771, max 519466; output tokens per turn median 4390, p95 8708, max 24231; longest finding text chars median 1135, p95 1688, max 2271.
- Triage sessions (n=38): model turns median 1, p95 2, max 2; tool calls 0; wall seconds median 30, p95 65, max 66; prompt chars median 6861, p95 8362, max 8448; input tokens per turn median 2261, p95 2673, max 5494; output tokens per turn median 3220, p95 5359, max 6940.

## 5. `warden status` output (quoted, run against the scratch policy and home)

```
pilot gate (replay "gsd-core-maintainer-set", 32 PR and 32 issue case(s); needs 20 and 20; model ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit): NOT QUALIFIED
  configuration: ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit | opencode 2.x | effort unset | sampling unset | structured-output prompt-only
  blocking-finding agreement 28/79 (35.4%) (bar 90%); triage agreement 17/32 (53.1%) (bar 90%)
  blocking findings assessed 14 (bar 10); critical cases detected 0/0
  - blocking-finding agreement 35% is below 90% (28 of 79)
  - triage agreement 53% is below 90% (17 of 32)
measured budgets (model ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit, from the last replay): review n=32 median 418.5s p95 943.2s max 1279s; triage n=32 median 34.4s p95 76.9s max 147.1s; tokens not measured; memory not measured
```

The other `status` lines (local stop, credentials, journal) describe the scratch instance and are not evidence about this model.

## 6. ADR passages

| Passage | Verdict | Evidence |
|---|---|---|
| ADR 0018: measured, not estimated; before/after on the same model, harness and settings | Held, as a baseline | This run fixes the "before" configuration (key digest above). No "after" exists yet. |
| ADR 0033 decision 3: provenance records the effective profile and configuration key | Held for the manifest | The manifest records the key, the profile (`window` with the context override marked) and the harness version. It does not record the effort the server applied. |
| ADR 0033 decision 4: json-schema chosen by replay | Unmeasured | No json-schema arm was run. This is the prompt-only arm only. |
| Qwen4 note and plan row 2: implement and retro replies fail on a missing closing `}` | Unmeasured | Replay covers review and triage only; implement and retro were not run. On the 64 replayed cases, 0 were rejected and 4 needed extra attempts, cause not recorded. |
| ADR 0033 question 4 (effort for the Qwen4 qualification) | Unmeasured | Effort was left unset; no effort arm was run. |

No falsification condition in the plan was hit, so no ADR text was amended.

## 7. Limitations

- One run of one model; run-to-run variance is not measured.
- The set was used whole by earlier runs, so its dev and holdout halves have been seen; this is not an untouched holdout and cannot support a qualification claim.
- Labels are the maintainer's history (triage labels derived from later closure labels are unreviewed); a disagreement can be a label error. A matching location alone does not establish a correct causal finding.
- The lookup clone was used (whole-file inline input and a read-only head snapshot), unlike the 2026-11-28 baseline.
- Finish reasons, the effort the server applied, token totals for the whole run and the repair-round split are not recorded and are unknown.
- The raw traces and model outputs are private (they contain source) and are not in the repository.
