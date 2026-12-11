# Run-to-run variation of the unchanged triage replay: five runs of one configuration (issue #313, W-68)

**Domain:** Five recorded triage replays of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the same 30 cases with the same prompt, policy, effort (`high`) and model server process. Nothing differs between the runs by design. ADR 0018 (replay as the measurement), ADR 0028 and ADR 0033 (the arms this variation is the yardstick for).
**Run:** 2026-12-10. Runs A and B are the two existing baseline runs (06:33 to 09:47 and 11:27 to 14:56 EST); runs C, D and E ran 15:14 to 19:07 EST, the three at the same time.
**Confidence:** HIGH for the counts (read from the five reports and their per-case trace files). MEDIUM for the spread figures: five runs give a standard deviation with four degrees of freedom, and the runs did not all share the same load on the server (section 1).

> **Result: agreement is stable (21, 21, 22, 22, 21 of 30; 27 of 30 cases gave the same match result in all five runs). Cost is not: total model turns ranged from 472 to 580 (standard deviation 46, 9% of the mean) and tool calls from 824 to 988 (standard deviation 70). The paired per-case 95% interval used in the earlier reports excluded zero for 3 of the 10 pairs of identical runs on turns and 4 of 10 on tool calls, so that interval alone does not separate an arm effect from run-to-run variation.** Measurement only: not a qualification run, and `.github/warden.yml` is untouched. Numbers and ids only; the traces stay outside the repository.

## 1. Setup

- Set: the 30 triage cases of the agent-decided set with repository snapshots (`gsd-core-maintainer-set-triage-context-leakfree`, `ownerReviewed: false`), SHA256 `d897b47ab784f51afa6f8e128a9208a2bf582b0515b0c314085b3e142e615056`.
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, `--context-limit 1048576`, runner OpenCode 2.4.1, Chat Completions. The endpoint reports no version or digest. Server process started 2026-12-10 06:30:08 EST with `--no-mtp --no-pld`; the same process id and start time were read after run E.
- Code: run A at ca46c57, run B at 2166bc3, runs C to E at 2a76e3d. `packages/` is identical across the three commits (`git diff` is empty).
- Policy: every run names the model and `reasoning: { effort: high, sentVia: reasoning_effort }`. All five saved reports carry the same configuration key (digest `33e9f9b2…2bdc4`, effort `high`, structured output `prompt-only`, sampling not set). The request on the wire was not captured.
- No sampling, output limit, attempt cap or budget was set. Whether the server's default sampling is deterministic was not checked.
- Load on the server differed: run A ran beside one other replay, run B beside two others, runs C to E beside each other. The server reports `max_concurrent: 1`. Wall times are therefore not comparable and are not analysed. Turn and tool-call totals do not follow the load (A 534 with one neighbour; B 472, C 475, D 538, E 580 with two).
- Run A is the `high` arm of [QWEN4-TRIAGE-EFFORT-HIGH-LOW-REPLAY-2026-12-10.md](QWEN4-TRIAGE-EFFORT-HIGH-LOW-REPLAY-2026-12-10.md); run B is the baseline of [QWEN4-TRIAGE-TRIMMED-PROMPT-REPLAY-2026-12-10.md](QWEN4-TRIAGE-TRIMMED-PROMPT-REPLAY-2026-12-10.md).

## 2. Results

| Measure | A | B | C | D | E | Mean | SD | Range |
|---|---|---|---|---|---|---|---|---|
| Accepted | 30 | 30 | 30 | 30 | 30 | 30 | 0 | 30 to 30 |
| Triage agreement, of 30 | 21 | 21 | 22 | 22 | 21 | 21.4 | 0.5 | 21 to 22 |
| First reply accepted, of 30 | 23 | 23 | 21 | 19 | 22 | 21.6 | 1.7 | 19 to 23 |
| Rejected replies, all | 8 | 8 | 10 | 12 | 10 | 9.6 | 1.7 | 8 to 12 |
| Rejected replies, citation not in the snapshot | 6 | 6 | 9 | 10 | 8 | 7.8 | 1.8 | 6 to 10 |
| Sessions | 30 | 30 | 30 | 30 | 30 | 30 | 0 | 30 to 30 |
| Model turns, total | 534 | 472 | 475 | 538 | 580 | 519.8 | 46.0 | 472 to 580 |
| Model turns, median per case | 16.5 | 14 | 15 | 16.5 | 18 | | | 14 to 18 |
| Tool calls, total | 923 | 831 | 824 | 930 | 988 | 899.2 | 70.2 | 824 to 988 |
| Tool calls, median per case | 30.5 | 28 | 26.5 | 28.5 | 28 | | | 26.5 to 30.5 |
| Largest input tokens in one request, median per case | 13615.5 | 12824 | 13678.5 | 13259.5 | 12283.5 | | | 12283.5 to 13678.5 |
| Largest output tokens in one request, median per case | 6711 | 6135.5 | 6231 | 6034.5 | 6214 | | | 6034.5 to 6711 |

SD is the sample standard deviation of the five run totals.

### Differences between pairs of identical runs

Ten pairs can be formed from five runs. Absolute difference in the run total:

| Measure | Smallest | Median | Largest |
|---|---|---|---|
| Triage agreement | 0 | 1 | 1 |
| Model turns | 3 | 60.5 | 108 |
| Tool calls | 7 | 95.5 | 164 |
| Rejected replies | 0 | 2 | 4 |
| Rejected replies, citation | 0 | 2 | 4 |

The earlier reports judged an arm by the mean per-case difference with a 95% interval from the paired t distribution (30 cases). Applied to the ten pairs of identical runs, that interval excluded zero in:

- model turns: 3 of 10 pairs (A against C, B against E, C against E);
- tool calls: 4 of 10 pairs (A against C, B against E, C against D, C against E);
- largest input tokens in one request: 0 of 10 pairs.

The ten pairs share runs and are not independent, so 3 of 10 is not an error rate. It does show that a paired interval excluding zero occurs between runs that differ in nothing.

### Agreement by case

- 20 cases matched in all five runs; 7 matched in none; 3 changed between runs.
- issue-5321 matched in 2 of 5 (C and D): `bug` / `likely-bug` when matched; `bug` / `needs-info` in B and E; `enhancement` / `feature-proposal` in A.
- issue-5494 matched in 4 of 5: `question` / `not-actionable` when matched; `bug` / `needs-info` in C.
- issue-47 matched in 1 of 5 (C, `bug` / `needs-info`); `bug` / `not-actionable` in A, B and D; `bug` / `likely-bug` in E.
- Four further cases returned different kind or outcome between runs without changing the match result: issue-5560 (`enhancement` or `feature`, matched in all), issue-73, issue-2696 and issue-4027 (matched in none).

### One environment note

Run C's report counts one environment problem of kind `missing-input`, on issue-5061. The other four reports carry no such count. The case's match result (no match) is the same in all five runs.

## 3. What this shows and does not show

- **Shown:** triage agreement on this set moves by at most one case between runs of one configuration. A one-case difference between arms (21 against 22) is inside that.
- **Shown:** total model turns and tool calls move by a median of 60 turns and 96 tool calls between two runs of one configuration, and by up to 108 and 164.
- **Shown:** the paired per-case interval is too narrow as a test between single runs: it excluded zero for identical configurations (section 2).
- **Bears on the effort report:** `low` used 446 turns and 767 tool calls. Both are below all five `high` runs (472 to 580; 824 to 988). Both are inside a 95% prediction interval for one further `high` run computed from the five (380 to 660 turns; 686 to 1113 tool calls; t with 4 degrees of freedom, normal totals assumed). A saving from `low` is neither established nor ruled out; `low` itself was run once.
- **Bears on the trimmed-prompt report, agreement:** both trimmed arms matched issue-5321 where their baseline did not. The unchanged prompt matched it in 2 of 5 runs, so that gain is not evidence of an effect.
- **Bears on the trimmed-prompt report, rejected replies:** capitals removed had 17 rejected replies, above all five baseline runs (8 to 12) and above the 95% prediction interval (4.5 to 14.7). Its 13 citation rejections are above all five (6 to 10) and at the edge of the interval (2.4 to 13.2). Method removed had 12 and 9, inside both ranges. The capitals arm was run once; the cause is not established.
- **Bears on the trimmed-prompt report, cost:** capitals removed (515 turns, 881 tool calls) is inside the range of the five baseline runs on both. Method removed (478 turns, 800 tool calls) is inside the range on turns and 24 tool calls below it, inside the prediction interval.
- **Not shown:** the source of the variation. Sampling was not set and the server's default was not read; server load differed between runs.
- **Not shown:** the variation of any other task (Review, Implement, Rework, Retro), any other model or any other set.

## 4. Use for later arms

Arithmetic from the five totals, not a rule added to the code or to an ADR:

- With one run per arm, the difference between two arms has a standard deviation of about 65 turns (46 × √2) and 99 tool calls (70 × √2) from run-to-run variation alone.
- With five runs per arm, the difference of the two means has a standard deviation of about 29 turns and 44 tool calls.
- An arm should be compared with the five-run figures in section 2, and a claimed cost effect needs repeated runs of the arm as well.

## 5. Per-case numbers

Runs in the order A / B / C / D / E. Matched: `Y` or `n` per run.

| Case | Matched | Model turns | Tool calls | Rejected replies |
|---|---|---|---|---|
| issue-4869 | YYYYY | 16 / 21 / 21 / 18 / 21 | 24 / 32 / 31 / 30 / 33 | 1 / 1 / 1 / 1 / 1 |
| issue-5004 | YYYYY | 15 / 13 / 13 / 13 / 14 | 31 / 28 / 27 / 26 / 27 | 0 / 0 / 0 / 0 / 0 |
| issue-5061 | nnnnn | 14 / 12 / 14 / 21 / 16 | 22 / 26 / 26 / 37 / 27 | 2 / 0 / 0 / 2 / 1 |
| issue-5189 | YYYYY | 13 / 5 / 10 / 11 / 10 | 20 / 7 / 15 / 20 / 15 | 0 / 0 / 1 / 0 / 0 |
| issue-5321 | nnYYn | 18 / 17 / 10 / 14 / 34 | 30 / 29 / 16 / 26 / 53 | 0 / 0 / 0 / 0 / 0 |
| issue-5451 | nnnnn | 27 / 14 / 22 / 20 / 19 | 43 / 23 / 35 / 40 / 41 | 1 / 1 / 1 / 0 / 2 |
| issue-5553 | YYYYY | 18 / 16 / 15 / 17 / 20 | 28 / 31 / 25 / 26 / 28 | 0 / 0 / 0 / 1 / 2 |
| issue-5726 | YYYYY | 19 / 18 / 18 / 21 / 23 | 31 / 31 / 35 / 34 / 36 | 0 / 0 / 0 / 0 / 0 |
| issue-5857 | YYYYY | 8 / 8 / 6 / 13 / 8 | 13 / 12 / 10 / 19 / 11 | 0 / 0 / 0 / 1 / 0 |
| issue-5960 | YYYYY | 23 / 17 / 24 / 14 / 15 | 40 / 28 / 40 / 26 / 27 | 0 / 0 / 0 / 1 / 1 |
| issue-2856 | YYYYY | 16 / 14 / 11 / 13 / 18 | 29 / 25 / 21 / 22 / 33 | 0 / 0 / 0 / 1 / 0 |
| issue-3241 | YYYYY | 22 / 14 / 21 / 44 / 18 | 44 / 32 / 35 / 71 / 35 | 0 / 0 / 0 / 1 / 0 |
| issue-3534 | YYYYY | 21 / 20 / 22 / 27 / 25 | 34 / 35 / 38 / 44 / 45 | 0 / 0 / 0 / 0 / 0 |
| issue-4039 | YYYYY | 15 / 10 / 10 / 17 / 13 | 27 / 19 / 19 / 32 / 27 | 0 / 0 / 0 / 0 / 0 |
| issue-4521 | YYYYY | 13 / 18 / 10 / 10 / 10 | 37 / 34 / 24 / 25 / 23 | 1 / 0 / 0 / 0 / 0 |
| issue-5560 | YYYYY | 11 / 14 / 10 / 15 / 13 | 19 / 25 / 22 / 27 / 23 | 0 / 0 / 0 / 0 / 0 |
| issue-73 | nnnnn | 7 / 5 / 7 / 6 / 8 | 14 / 10 / 11 / 9 / 16 | 1 / 0 / 1 / 1 / 1 |
| issue-1451 | YYYYY | 20 / 14 / 11 / 16 / 22 | 34 / 29 / 21 / 29 / 44 | 1 / 1 / 1 / 0 / 0 |
| issue-2613 | YYYYY | 14 / 13 / 10 / 14 / 11 | 25 / 26 / 16 / 24 / 20 | 0 / 0 / 1 / 0 / 0 |
| issue-2696 | nnnnn | 48 / 36 / 37 / 36 / 48 | 68 / 56 / 59 / 54 / 74 | 0 / 0 / 1 / 0 / 0 |
| issue-3340 | nnnnn | 9 / 19 / 15 / 13 / 16 | 16 / 33 / 27 / 24 / 27 | 0 / 0 / 0 / 0 / 0 |
| issue-4027 | nnnnn | 24 / 13 / 16 / 14 / 23 | 45 / 27 / 32 / 33 / 47 | 0 / 1 / 0 / 1 / 0 |
| issue-4884 | YYYYY | 17 / 27 / 20 / 19 / 18 | 34 / 45 / 33 / 32 / 28 | 0 / 0 / 1 / 0 / 1 |
| issue-5494 | YYnYY | 26 / 22 / 28 / 25 / 31 | 45 / 33 / 48 / 41 / 52 | 1 / 2 / 2 / 1 / 1 |
| issue-1650 | YYYYY | 18 / 24 / 19 / 25 / 40 | 35 / 38 / 30 / 42 / 53 | 0 / 1 / 0 / 0 / 0 |
| issue-2167 | YYYYY | 13 / 15 / 9 / 18 / 17 | 20 / 25 / 16 / 32 / 28 | 0 / 1 / 0 / 0 / 0 |
| issue-2052 | YYYYY | 16 / 11 / 17 / 12 / 15 | 27 / 21 / 27 / 22 / 28 | 0 / 0 / 0 / 0 / 0 |
| issue-3553 | nnnnn | 8 / 10 / 8 / 6 / 10 | 15 / 16 / 13 / 10 / 15 | 0 / 0 / 0 / 0 / 0 |
| issue-3580 | YYYYY | 19 / 12 / 15 / 19 / 22 | 31 / 21 / 24 / 28 / 35 | 0 / 0 / 0 / 0 / 0 |
| issue-47 | nnYnn | 26 / 20 / 26 / 27 / 22 | 42 / 34 / 48 / 45 / 37 | 0 / 0 / 0 / 1 / 0 |
