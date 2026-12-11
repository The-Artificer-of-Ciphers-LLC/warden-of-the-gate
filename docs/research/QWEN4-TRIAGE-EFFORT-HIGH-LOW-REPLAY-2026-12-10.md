# Triage replay at two named efforts, `high` and `low` (issue #313, W-68)

**Domain:** Two recorded triage replays of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the same 30 cases, differing only in the reasoning effort named in the model profile. ADR 0033 decisions 5, 6 and 8 and owner question 4.
**Run:** 2026-12-10 06:33 to 09:47 EST, the two arms at the same time against the one model server.
**Confidence:** HIGH for the counts (read from the two reports and the per-case trace files). LOW for the agreement difference: one run per case per arm. LOW for the turn and tool-call differences: the paired intervals exclude zero, but a second run of the `high` configuration differed from the first by nearly as much (section 3).

> **Result: `low` agreed with the recorded decisions as often as `high` (22 against 21 of 30; paired difference high minus low −0.03, 95% interval −0.10 to +0.03) and used fewer model turns and tool calls in this one run; a later repeat of `high` shows that difference is the size of run-to-run variation (section 3).** Nothing is adopted: this is triage only, one run per arm, and not a qualification run. `.github/warden.yml` is untouched. Numbers and ids only; the traces stay outside the repository.

## 1. Setup

- Set: the 30 triage cases of the agent-decided set with repository snapshots (`gsd-core-maintainer-set-triage-context-leakfree`, `ownerReviewed: false`), SHA256 `d897b47ab784f51afa6f8e128a9208a2bf582b0515b0c314085b3e142e615056`. The same file as the skill replay ([SKILL-TRIAGE-CITATION-FORM-REPLAY-2026-12-09.md](SKILL-TRIAGE-CITATION-FORM-REPLAY-2026-12-09.md)).
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, `--context-limit 1048576`, runner OpenCode 2.4.1, Chat Completions. The endpoint reports no version or digest (`identity.source: none`), so it is not shown that the weights were the same as in earlier reports.
- Code: `main` at ca46c57 for both arms.
- Policy: each arm read the pool from a local scratch ref (never pushed) that differs from `main`'s `.github/warden.yml` in the model line and in `runtime.profiles.<model>.reasoning: { effort: high | low, sentVia: reasoning_effort }`. The two refs differ from each other in the effort word only.
- What is recorded about the effort: each saved report's `configurationKey.effort` is `{ word: high, sentVia: reasoning_effort }` and `{ word: low, sentVia: reasoning_effort }`. **Not observed:** the request on the wire, and the effort the server applied (it does not report one).
- Structured output `prompt-only` in both arms (`configurationKey.structuredOutput`). No sampling, output limit, attempt cap or budget was set.
- Server state, read after the run: the mlx-serve process started 2026-12-10 06:30:08 EST with `--no-mtp --no-pld` and was still that process afterwards, so both arms ran with MTP and PLD off.
- The arms ran concurrently, so wall times are not comparable with a sequential run, and each arm's wall time depends on the other arm's load.

## 2. Results

| Measure | `high` | `low` |
|---|---|---|
| Accepted | 30 of 30 | 30 of 30 |
| Triage agreement | 21 of 30 | 22 of 30 |
| First reply accepted | 23 of 30 | 24 of 30 |
| Replies rejected for a citation | 6 (in 6 cases) | 6 (in 6 cases) |
| Replies rejected as unparseable JSON | 2 | 0 |
| Sessions | 30 | 30 |
| Finish reasons | `stop` 38 of 38 | `stop` 36 of 36 |
| Model turns, median / total | 16.5 / 534 | 14.5 / 446 |
| Tool calls, median / total | 30.5 / 923 | 25 / 767 |
| Largest input tokens in one request, median per session | 13615.5 | 11918.5 |
| Largest output tokens in one request, median per session | 6711 | 4835.5 |
| Prompt characters, median | 8951 | 8951 |
| Sum of case wall time | 195 min | 166 min |

The token figures are the largest single request of a session, which is what the run records; totals per session are not recorded.

### Paired differences, `high` minus `low`

Mean of the per-case differences with a 95% interval from the paired t distribution. "Accepted by both" is all 30 cases; "matched by both" is the 21 cases where both arms agreed with the recorded decision.

| Measure | All 30 (accepted by both) | 21 matched by both |
|---|---|---|
| Agreement (0 or 1 per case) | −0.03 (−0.10 to +0.03) | n/a |
| Model turns | +2.9 (+0.6 to +5.3) | +2.0 (+0.2 to +3.8) |
| Tool calls | +5.2 (+2.2 to +8.2) | +4.2 (+1.6 to +6.9) |
| Largest output tokens in one request | +1775 (+392 to +3158) | +1034 (−419 to +2486) |
| Largest input tokens in one request | +4483 (−557 to +9522) | +5027 (−2275 to +12330) |
| Wall time, seconds | +57 (−7 to +122) | +42 (−35 to +119) |
| Rejected replies | +0.07 (−0.10 to +0.23) | not computed |

Agreement by case: 21 matched in both arms, 8 in neither, 1 in `low` only (issue-5321), 0 in `high` only. With one discordant case the t interval on agreement is a coarse description, not a test.

### Cases where the two arms returned different results

- issue-5321: `high` returned kind `enhancement`, outcome `feature-proposal` (no match); `low` returned kind `bug`, outcome `likely-bug` (match).
- issue-4027: `high` returned `feature-proposal`, `low` returned `needs-info`, both kind `feature`; neither matched.

The other 28 cases returned the same kind and outcome in both arms.

## 3. What this shows and does not show

- **Shown:** on this set, naming `low` did not lower triage agreement against `high`, and the 95% interval on the difference (−0.10 to +0.03) does not show `high` ahead.
- **Shown:** `high` used more model turns and tool calls per case (intervals exclude zero on all 30 and on the 21 matched by both): 20% more turns and 20% more tool calls in total.
- **Shown:** every reply in both arms finished with `stop`; neither arm stopped on a length limit.
- **Not shown:** that the server applied the two words. The profile and the saved configuration key name them; the request was not captured and the server reports no applied effort. The lower turn, tool and output-token counts under `low` are consistent with it but are not that observation.
- **Not shown:** that the turn difference is larger than run-to-run variation. The no-skill arm of the skill replay ran the same 30 cases with no effort named (ADR 0033 records the server applying `high` then) and used 471 turns and 810 tool calls with 22 of 30 agreement: fewer turns than either arm here. That arm ran on other code (b1fafe0) and beside two other arms, so it is not a third arm of this experiment.
- **Added after a later run the same day:** a second run of the `high` configuration, on the same code, policy and server process, used 472 turns and 831 tool calls with the same 21 cases matched ([QWEN4-TRIAGE-TRIMMED-PROMPT-REPLAY-2026-12-10.md](QWEN4-TRIAGE-TRIMMED-PROMPT-REPLAY-2026-12-10.md)). The two `high` runs differ by 62 turns; `high` and `low` here differ by 88. The turn and tool-call difference above is therefore of the same size as run-to-run variation and is not established as an effect of the effort.
- **Added after three more `high` runs the same day:** five runs of the `high` configuration used 472 to 580 turns and 824 to 988 tool calls (agreement 21 or 22 of 30). `low`'s 446 turns and 767 tool calls are below all five and inside a 95% prediction interval for one further `high` run (380 to 660; 686 to 1113). A saving from `low` is neither established nor ruled out. See [QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md](QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md).
- **Not shown:** anything about Review, Implement or Retro. ADR 0033 decision 8 lets each task start at its own word; only Triage was run.
- **Not shown:** an effect on the quality of the summaries or citations; only kind and outcome agreement is scored.

## 4. ADR text

ADR 0033 decision 6 ("raise effort before adding text") states no falsification condition, and this run does not test it: the replies were not shallow or early-stopped in either arm. The run does bear on owner question 4 (which effort the Qwen4 qualification uses); ADR 0033 carries a one-line note with the figures. No decision text is changed.

## 5. Per-case numbers

Columns per arm: matched, rejected replies, model turns, tool calls, largest input tokens in one request, largest output tokens in one request, wall seconds.

| Case | high: M | Rej | Turns | Tools | In | Out | Wall | low: M | Rej | Turns | Tools | In | Out | Wall |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| issue-4869 | yes | 1 | 16 | 24 | 6479 | 8140 | 607 | yes | 1 | 8 | 14 | 3988 | 3751 | 262 |
| issue-5004 | yes | 0 | 15 | 31 | 87083 | 5159 | 663 | yes | 0 | 19 | 36 | 16985 | 8663 | 775 |
| issue-5061 | no | 2 | 14 | 22 | 15830 | 5511 | 405 | no | 0 | 13 | 23 | 14505 | 5964 | 316 |
| issue-5189 | yes | 0 | 13 | 20 | 8931 | 4212 | 186 | yes | 0 | 8 | 16 | 14322 | 4403 | 182 |
| issue-5321 | no | 0 | 18 | 30 | 4491 | 15736 | 790 | yes | 0 | 7 | 12 | 5322 | 6049 | 394 |
| issue-5451 | no | 1 | 27 | 43 | 21997 | 5784 | 498 | no | 1 | 14 | 24 | 20418 | 4117 | 356 |
| issue-5553 | yes | 0 | 18 | 28 | 4709 | 3529 | 328 | yes | 0 | 11 | 21 | 4505 | 3971 | 219 |
| issue-5726 | yes | 0 | 19 | 31 | 10696 | 4774 | 364 | yes | 0 | 16 | 29 | 3965 | 4675 | 306 |
| issue-5857 | yes | 0 | 8 | 13 | 3459 | 4168 | 159 | yes | 0 | 7 | 12 | 7160 | 2926 | 144 |
| issue-5960 | yes | 0 | 23 | 40 | 10400 | 5157 | 363 | yes | 0 | 18 | 33 | 10400 | 4814 | 262 |
| issue-2856 | yes | 0 | 16 | 29 | 15368 | 4730 | 348 | yes | 0 | 17 | 27 | 15368 | 4957 | 380 |
| issue-3241 | yes | 0 | 22 | 44 | 17222 | 13196 | 638 | yes | 0 | 16 | 28 | 6999 | 8735 | 308 |
| issue-3534 | yes | 0 | 21 | 34 | 15998 | 7884 | 323 | yes | 0 | 25 | 37 | 12812 | 4079 | 389 |
| issue-4039 | yes | 0 | 15 | 27 | 23208 | 5075 | 288 | yes | 0 | 10 | 21 | 19637 | 4456 | 255 |
| issue-4521 | yes | 1 | 13 | 37 | 5564 | 5906 | 380 | yes | 0 | 11 | 25 | 4087 | 7533 | 274 |
| issue-5560 | yes | 0 | 11 | 19 | 8189 | 5116 | 220 | yes | 0 | 13 | 25 | 17702 | 7301 | 294 |
| issue-73 | no | 1 | 7 | 14 | 17580 | 2493 | 142 | no | 1 | 8 | 13 | 6348 | 3219 | 153 |
| issue-1451 | yes | 1 | 20 | 34 | 12242 | 7516 | 373 | yes | 1 | 13 | 24 | 7157 | 4857 | 230 |
| issue-2613 | yes | 0 | 14 | 25 | 23678 | 10499 | 296 | yes | 0 | 9 | 16 | 5061 | 3106 | 145 |
| issue-2696 | no | 0 | 48 | 68 | 14034 | 8214 | 591 | no | 1 | 24 | 42 | 12091 | 10601 | 750 |
| issue-3340 | no | 0 | 9 | 16 | 13201 | 10944 | 291 | no | 0 | 17 | 27 | 6473 | 2400 | 200 |
| issue-4027 | no | 0 | 24 | 45 | 14714 | 12758 | 672 | no | 0 | 15 | 33 | 15135 | 6298 | 330 |
| issue-4884 | yes | 0 | 17 | 34 | 9689 | 9459 | 636 | yes | 0 | 17 | 29 | 11746 | 4627 | 236 |
| issue-5494 | yes | 1 | 26 | 45 | 14030 | 9438 | 564 | yes | 1 | 27 | 42 | 13945 | 15299 | 806 |
| issue-1650 | yes | 0 | 18 | 35 | 15315 | 11267 | 250 | yes | 0 | 23 | 35 | 12873 | 5972 | 448 |
| issue-2167 | yes | 0 | 13 | 20 | 23640 | 3642 | 185 | yes | 0 | 10 | 16 | 18486 | 4278 | 205 |
| issue-2052 | yes | 0 | 16 | 27 | 11030 | 7542 | 157 | yes | 0 | 18 | 31 | 16795 | 5995 | 228 |
| issue-3553 | no | 0 | 8 | 15 | 10448 | 11073 | 264 | no | 0 | 9 | 13 | 7445 | 4425 | 206 |
| issue-3580 | yes | 0 | 19 | 31 | 14979 | 5774 | 214 | yes | 0 | 15 | 22 | 12340 | 6078 | 318 |
| issue-47 | no | 0 | 26 | 42 | 8723 | 8165 | 482 | no | 0 | 28 | 41 | 4381 | 6060 | 587 |
