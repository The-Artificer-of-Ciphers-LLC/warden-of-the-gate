# Triage replay with trimmed prompts: capitals removed, diagnostic method removed (issue #313, W-68)

**Domain:** Three recorded triage replays of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the same 30 cases: the prompt as on `main`, the prompt with its three one-word capitals lowercased, and the prompt without its "Diagnostic method" paragraph. ADR 0028, proposed amendment of 2026-12-09. A fourth column repeats the baseline: the `high` arm of the effort replay run the same morning on the same prompt, policy and server process.
**Run:** 2026-12-10 11:27 to 15:05 EST, the three arms at the same time against the one model server.
**Confidence:** HIGH for the counts (read from the reports and the per-case trace files). LOW for every difference between arms: one run per arm, and the two runs of the unchanged prompt differ from each other by about as much as the trimmed arms differ from the baseline (section 3).

> **Result: neither removal lowered agreement (22 of 30 in both trimmed arms against 21), and neither showed a saving in turns, tool calls or tokens that stands clear of run-to-run variation. Both trimmed arms had more rejected replies (17 and 12 against 8). No prompt text is removed.** Measurement only: not a qualification run, and `.github/warden.yml` is untouched. Numbers and ids only; the traces stay outside the repository.

## 1. Setup

- Set: the 30 triage cases of the agent-decided set with repository snapshots (`gsd-core-maintainer-set-triage-context-leakfree`, `ownerReviewed: false`), SHA256 `d897b47ab784f51afa6f8e128a9208a2bf582b0515b0c314085b3e142e615056`.
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, `--context-limit 1048576`, runner OpenCode 2.4.1, Chat Completions. The endpoint reports no version or digest. Server process started 2026-12-10 06:30:08 EST with `--no-mtp --no-pld`, the same process before and after the run.
- Code: `main` at 2166bc3 for the baseline. Each trimmed arm is that commit plus one change on a local scratch branch (never pushed):
  - **Capitals removed:** in `triage/rules.ts`, "Triage ONLY the issue below", "You may NOT close or reject anything" and "grounded in THIS issue" lowercased. Section labels (`ISSUE #`, `BODY:`, `CONVERSATION:`) are unchanged.
  - **Method removed:** the "Diagnostic method: ..." paragraph deleted from `buildTriagePrompt` in `triage/slice.ts` (622 characters fewer in the median prompt).
- Checked in the trace files: the first prompt of every case contains the capitals and the method paragraph in exactly the arms that should have them (30 of 30 each way).
- Policy: all arms name the model and `reasoning: { effort: high, sentVia: reasoning_effort }`; each saved report's configuration key records `high` and `prompt-only`. The request on the wire was not captured.
- No sampling, output limit, attempt cap or budget was set. The arms ran concurrently, so wall times are not comparable with a sequential run.
- The morning repeat is the `high` arm of [QWEN4-TRIAGE-EFFORT-HIGH-LOW-REPLAY-2026-12-10.md](QWEN4-TRIAGE-EFFORT-HIGH-LOW-REPLAY-2026-12-10.md) (code ca46c57; `packages/` is identical to 2166bc3). It ran beside one other arm, not two.

## 2. Results

| Measure | Baseline, morning | Baseline | Capitals removed | Method removed |
|---|---|---|---|---|
| Accepted | 30 of 30 | 30 of 30 | 30 of 30 | 30 of 30 |
| Triage agreement | 21 of 30 | 21 of 30 | 22 of 30 | 22 of 30 |
| First reply accepted | 23 of 30 | 23 of 30 | 17 of 30 | 19 of 30 |
| Rejected replies, all | 8 | 8 | 17 | 12 |
| Rejected replies, citation not in the snapshot | 6 | 6 | 13 | 9 |
| Sessions | 30 | 30 | 31 | 30 |
| Model turns, median / total | 16.5 / 534 | 14 / 472 | 16 / 515 | 14 / 478 |
| Tool calls, median / total | 30.5 / 923 | 28 / 831 | 29 / 881 | 24.5 / 800 |
| Largest input tokens in one request, median per case | 13615.5 | 12824 | 11665.5 | 12232.5 |
| Largest output tokens in one request, median per case | 6711 | 6135.5 | 5202 | 4854.5 |
| Sum of case wall time | 195 min | 210 min | 218 min | 199 min |

### Paired differences against the baseline run beside them

Mean per-case difference, arm minus baseline, with a 95% interval from the paired t distribution. The last column is the same calculation between the two runs of the unchanged prompt (baseline minus the morning run), as a measure of run-to-run variation.

| Measure | Capitals removed | Method removed | Baseline against its morning repeat |
|---|---|---|---|
| Agreement (0 or 1 per case) | +0.03 (−0.03 to +0.10) | +0.03 (−0.03 to +0.10) | 0.00 (no case differs) |
| Model turns | +1.4 (−1.0 to +3.8) | +0.2 (−1.7 to +2.1) | −2.1 (−4.2 to +0.1) |
| Tool calls | +1.7 (−1.9 to +5.3) | −1.0 (−3.9 to +1.9) | −3.1 (−6.2 to +0.1) |
| Largest input tokens in one request | +380 (−3444 to +4204) | −1384 (−2914 to +145) | −2768 (−7055 to +1520) |
| Largest output tokens in one request | −264 (−1515 to +988) | −827 (−2185 to +530) | −1065 (−2449 to +319) |
| Rejected replies | +0.30 (0.00 to +0.60) | +0.13 (−0.06 to +0.32) | 0.00 (−0.22 to +0.22) |

On the 21 cases matched by both an arm and the baseline: capitals removed, turns +1.4 (−1.8 to +4.6), tool calls +2.0 (−2.8 to +6.9); method removed, turns −0.8 (−3.0 to +1.4), tool calls −2.5 (−5.9 to +0.9), largest output tokens −1222 (−2827 to +382).

Agreement by case: both trimmed arms matched the 21 cases the baseline matched, plus issue-5321. Neither lost a case.

### Cases where the arms returned different results

- issue-5321: baseline `bug` / `needs-info` (no match); capitals removed `bug` / `likely-bug` (match); method removed `bug` / `likely-bug` (match)
- issue-5560: baseline `feature` / `feature-proposal` (match); capitals removed `enhancement` / `feature-proposal` (match); method removed `enhancement` / `feature-proposal` (match)
- issue-2696: baseline `bug` / `needs-info` (no match); capitals removed `bug` / `needs-info` (no match); method removed `bug` / `likely-bug` (no match)
- issue-4027: baseline `feature` / `feature-proposal` (no match); capitals removed `feature` / `needs-info` (no match); method removed `feature` / `feature-proposal` (no match)
- issue-47: baseline `bug` / `not-actionable` (no match); capitals removed `bug` / `likely-bug` (no match); method removed `bug` / `likely-bug` (no match)

## 3. What this shows and does not show

- **Shown:** on this set, removing the capitals or the method paragraph did not lower triage agreement. Each trimmed arm matched every case the baseline matched.
- **Shown:** every interval on turns, tool calls and tokens contains zero. No cost saving and no cost increase is established for either removal.
- **Shown:** two runs of the unchanged prompt, same code, policy, effort and server process, differ by 62 model turns and 92 tool calls in total (472 against 534; 831 against 923), with the same 21 cases matched. A difference of that size between arms is not evidence of an effect.
- **Shown:** both trimmed arms had more rejected replies, mostly citations of a file not in the snapshot: 13 (capitals removed) and 9 (method removed) against 6 in each baseline run. For capitals removed the interval on rejected replies touches zero (0.00 to +0.60). No removed sentence mentions citations in the capitals arm; the cause is not established.
- **Not shown:** that either removal is safe to make. ADR 0028 removes a scaffold "only when the trimmed arm is not worse on agreement and costs no more in turns, tool calls or tokens". Agreement held; on cost the capitals arm's totals are higher than the baseline's and the method arm's are mixed (6 more turns, 31 fewer tool calls), all inside the variation measured between the two baseline runs.
- **Not shown:** anything about the other removals the amendment names: the review `method` rule, the debugging method in `implement/slice.ts`, the claim-investigation lines in `implement/rework.ts`, and the capitals in the Implement, Rework, Retro and Review prompts. None was run.
- **Bears on the effort report:** its `high` arm used 88 more turns than `low`; the baseline here, also `high`, used 62 fewer turns than that same `high` arm. The effort report's turn and tool-call difference is therefore of the same size as run-to-run variation, although its paired interval excluded zero.
- **Added after three more baseline runs the same day:** five runs of the unchanged prompt gave agreement 21, 21, 22, 22, 21 and matched issue-5321 in 2 of 5, so the trimmed arms' extra case is not evidence of an effect. Rejected replies were 8 to 12 across the five (citation 6 to 10); capitals removed's 17 (13) is above that range, method removed's 12 (9) is inside it. See [QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md](QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md).

## 4. Decision under ADR 0028

No prompt text is removed. ADR 0028's amendment keeps its wording; its status line now records that the two Triage arms ran and what they found. A removal would need repeated runs per arm so that the between-run variation can be separated from the effect.

## 5. Per-case numbers

Columns per arm: matched, rejected replies, model turns, tool calls.

| Case | Morning: M | Rej | Turns | Tools | Baseline: M | Rej | Turns | Tools | Capitals: M | Rej | Turns | Tools | Method: M | Rej | Turns | Tools |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| issue-4869 | yes | 1 | 16 | 24 | yes | 1 | 21 | 32 | yes | 1 | 12 | 18 | yes | 1 | 14 | 21 |
| issue-5004 | yes | 0 | 15 | 31 | yes | 0 | 13 | 28 | yes | 1 | 13 | 23 | yes | 0 | 11 | 23 |
| issue-5061 | no | 2 | 14 | 22 | no | 0 | 12 | 26 | no | 1 | 14 | 27 | no | 0 | 14 | 24 |
| issue-5189 | yes | 0 | 13 | 20 | yes | 0 | 5 | 7 | yes | 0 | 8 | 14 | yes | 0 | 7 | 11 |
| issue-5321 | no | 0 | 18 | 30 | no | 0 | 17 | 29 | yes | 1 | 12 | 20 | yes | 0 | 15 | 26 |
| issue-5451 | no | 1 | 27 | 43 | no | 1 | 14 | 23 | no | 2 | 10 | 16 | no | 2 | 13 | 20 |
| issue-5553 | yes | 0 | 18 | 28 | yes | 0 | 16 | 31 | yes | 0 | 19 | 32 | yes | 0 | 13 | 25 |
| issue-5726 | yes | 0 | 19 | 31 | yes | 0 | 18 | 31 | yes | 0 | 18 | 33 | yes | 0 | 26 | 44 |
| issue-5857 | yes | 0 | 8 | 13 | yes | 0 | 8 | 12 | yes | 0 | 8 | 12 | yes | 1 | 12 | 18 |
| issue-5960 | yes | 0 | 23 | 40 | yes | 0 | 17 | 28 | yes | 0 | 30 | 54 | yes | 0 | 18 | 30 |
| issue-2856 | yes | 0 | 16 | 29 | yes | 0 | 14 | 25 | yes | 0 | 12 | 20 | yes | 1 | 11 | 16 |
| issue-3241 | yes | 0 | 22 | 44 | yes | 0 | 14 | 32 | yes | 0 | 23 | 43 | yes | 0 | 14 | 26 |
| issue-3534 | yes | 0 | 21 | 34 | yes | 0 | 20 | 35 | yes | 0 | 20 | 32 | yes | 0 | 24 | 36 |
| issue-4039 | yes | 0 | 15 | 27 | yes | 0 | 10 | 19 | yes | 0 | 14 | 26 | yes | 1 | 13 | 23 |
| issue-4521 | yes | 1 | 13 | 37 | yes | 0 | 18 | 34 | yes | 1 | 12 | 32 | yes | 0 | 8 | 20 |
| issue-5560 | yes | 0 | 11 | 19 | yes | 0 | 14 | 25 | yes | 2 | 21 | 32 | yes | 0 | 12 | 21 |
| issue-73 | no | 1 | 7 | 14 | no | 0 | 5 | 10 | no | 2 | 7 | 10 | no | 1 | 7 | 12 |
| issue-1451 | yes | 1 | 20 | 34 | yes | 1 | 14 | 29 | yes | 2 | 29 | 50 | yes | 1 | 15 | 26 |
| issue-2613 | yes | 0 | 14 | 25 | yes | 0 | 13 | 26 | yes | 0 | 15 | 28 | yes | 0 | 18 | 34 |
| issue-2696 | no | 0 | 48 | 68 | no | 0 | 36 | 56 | no | 1 | 49 | 68 | no | 0 | 48 | 70 |
| issue-3340 | no | 0 | 9 | 16 | no | 0 | 19 | 33 | no | 0 | 20 | 38 | no | 0 | 16 | 26 |
| issue-4027 | no | 0 | 24 | 45 | no | 1 | 13 | 27 | no | 1 | 19 | 35 | no | 1 | 19 | 43 |
| issue-4884 | yes | 0 | 17 | 34 | yes | 0 | 27 | 45 | yes | 1 | 17 | 28 | yes | 0 | 17 | 29 |
| issue-5494 | yes | 1 | 26 | 45 | yes | 2 | 22 | 33 | yes | 0 | 17 | 33 | yes | 1 | 22 | 36 |
| issue-1650 | yes | 0 | 18 | 35 | yes | 1 | 24 | 38 | yes | 1 | 15 | 23 | yes | 0 | 16 | 27 |
| issue-2167 | yes | 0 | 13 | 20 | yes | 1 | 15 | 25 | yes | 0 | 14 | 24 | yes | 1 | 14 | 23 |
| issue-2052 | yes | 0 | 16 | 27 | yes | 0 | 11 | 21 | yes | 0 | 20 | 33 | yes | 0 | 13 | 19 |
| issue-3553 | no | 0 | 8 | 15 | no | 0 | 10 | 16 | no | 0 | 10 | 16 | no | 0 | 10 | 18 |
| issue-3580 | yes | 0 | 19 | 31 | yes | 0 | 12 | 21 | yes | 0 | 18 | 30 | yes | 0 | 12 | 17 |
| issue-47 | no | 0 | 26 | 42 | no | 0 | 20 | 34 | no | 0 | 19 | 31 | no | 1 | 26 | 36 |
