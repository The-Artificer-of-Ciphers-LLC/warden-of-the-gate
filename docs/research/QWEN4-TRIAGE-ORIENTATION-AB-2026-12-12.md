# Triage replay with and without the orientation block (issue #184, ADR 0028 part 3)

**Domain:** Two recorded triage replays of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the same 30 cases, differing only in the replay flag `--orientation`. This is ladder arm A against arm B of [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md).
**Run:** 2026-12-12, arm B 12:46 to 15:17 UTC, then arm A 15:17 to 18:30 UTC, one after the other on the one model server.
**Confidence:** HIGH for the counts (read from the two replay reports). LOW for any difference between the arms: one run per arm, and every difference below is inside the variation that five runs of an unchanged configuration showed ([variation report](QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md)).

> **Result: no effect of the orientation block is shown.** Arm B agreed with the recorded decision on 22 of 30 cases and arm A on 21 (paired difference B minus A +0.03, 95% interval −0.03 to +0.10). The one case that differs, issue-5321, matched in 2 of 5 runs of the unchanged prompt. Nothing is adopted; the block stays off by default.

## 1. Setup

- Set: the 30 triage cases with repository snapshots and no comment that states the outcome (`gsd-core-maintainer-set-triage-context-leakfree`). The file was rebuilt on 2026-12-12 because the earlier copy was lost with a cleared scratch directory; its case content reproduces the two recorded content checksums of the triage-only and leak-free sets, and the recorded file checksum of the earlier copy (`d897b47a…`) could not be reproduced, so the file layout differs. SHA256 of the file used: `e0e35f869e884c83810e9ac1646e49cd467bb618cfb5e1593db4d3ba8f8b3bee`. Validation: 30 counted, 0 rejected, no case flagged critical.
- Code: `main` at `8b2e678` plus one local commit that sets the pool to Qwen4 with effort `high` (never pushed).
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, runner OpenCode 2.4.1, Chat Completions, `--context-limit 1048576`. The endpoint reports no version or digest, so it is not shown that the weights are those of earlier reports. The server process had been restarted that morning.
- Both arms: `--require-repo-context`, tools `read`, `glob` and `grep` on the snapshot. Arm B adds `--orientation`: the repository's top-level layout, README headings and the paths of its instruction files, built without a model.
- ADR 0028 says to run the ladder on the dev half only. All 30 cases were run, as in the earlier triage reports, so the two can be compared with them.

## 2. Results

| | Arm A (no orientation) | Arm B (orientation) |
|---|---|---|
| Agreement with the recorded decision | 21 of 30 | 22 of 30 |
| Sessions, attempts | 30, 30 | 30, 30 |
| Results accepted | 30 | 30 |
| Rejected replies (cases with one) | 9 (8) | 13 (12) |
| Model turns, total (median per session) | 530 (17) | 477 (15) |
| Tool calls, total (median) | 886 (29) | 820 (25) |
| Prompt characters, median | 8,977 | 10,008 |
| Largest input tokens in one request, median (max) | 13,470 (32,645) | 12,012 (28,414) |
| Session wall time, total s | 11,452 | 8,925 |
| `environmentProblem` reports | 0 | 1 (`missing-input`, issue-2052) |

On the 21 cases both arms matched (ADR 0018's rule for cost):

| | Arm A | Arm B |
|---|---|---|
| Model turns | 352 | 331 |
| Tool calls | 603 | 585 |
| Session wall time, s | 5,339 | 5,540 |

- Flips: one case, issue-5321 (wrong in A, right in B). Eight cases are wrong in both: 5061, 5451, 73, 2696, 3340, 4027, 3553 and 47. Six of those eight are the cases the 2026-12-07 repair-prompt report found wrong in all three of its runs.
- The label differs on three cases: 5321, 2696 and 47 (the last two wrong under both labels).
- Arm A's wall total includes one session of 3,069 s (issue-5321, 23 turns); arm B's longest was 645 s. The cause of the long session was not examined.

## 3. Reading

- **Shown:** with the orientation block, agreement was not lower and the measured costs were not higher on the cases both arms matched, in this one run.
- **Not shown: a gain.** Five runs of the unchanged triage prompt agreed on 21, 21, 22, 22 and 21 of 30, used 472 to 580 model turns, and had 8 to 12 rejected replies. Arm A (21, 530, 9) is inside that range. Arm B is inside it on agreement and turns (22, 477) and one above it on rejected replies (13). The paired interval includes zero. Under ADR 0022's definition, which ADR 0028 names as the test, arm B is not better.
- **Not shown: harm.** The interval also does not exclude a small gain. One run per arm cannot separate the two.
- **Not examined:** why replies were rejected in either arm; whether any session read the files the orientation block names; whether the one `missing-input` report in arm B was true. The traces stay outside the repository.
- **Not run:** any task other than Triage; the dev and holdout split; a live `warden run`.

## 4. What follows for ADR 0028 part 3

- Part 3 stands as built: Triage gets the read-only snapshot, and a citation must name a path in it.
- The orientation block is not made automatic in a live run. It stays a replay flag, off by default. A repeat with several runs per arm is the way to reopen it; this report gives no reason to spend that time before the other open arms.
- The next ladder step in the ADR is the oracle arm on the cases both arms get wrong. The eight above are that list. Earlier reports found that most of them rest on a maintainer's policy choice or on information the case does not carry ([ADR 0027](../adr/0027-replay-cases-are-validated.md), evidence of 2026-12-12), so the first question for those cases is whether the expectation can be reached at all.
