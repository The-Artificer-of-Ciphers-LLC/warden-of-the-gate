# Triage replay with and without the `triage-citation-form` skill (issue #314, W-69)

**Domain:** Three recorded triage replays of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on the same 30 cases: no skill offered, the skill offered under its old description (a mandate), and the skill offered under its reworded description (an offer). ADR 0035 decisions 6 and 8.
**Run:** 2026-12-09 20:55 to 2026-12-10 01:21 EST, the three arms at the same time against the one model server.
**Confidence:** HIGH for the counts (read from the three reports and the per-case trace files). LOW for any difference of one to three cases between arms: one run per arm, and earlier same-configuration reruns of this model moved more cases than that (`QWEN4-AB-REPLAY-112-RETRIES-AND-MOVED-CASES-2026-12-07.md`).

> **Result: the skill did not help, under either description. It stays unassigned.** Citation rejections were 6 with no skill, 12 under the old description and 7 under the new one. The model loaded the skill in 7 of 30 sessions (old description) and 3 of 30 (new). Both skill arms used more turns and tool calls. Measurement only: not a qualification run, and `.github/warden.yml` is untouched. Numbers and ids only; the traces stay outside the repository.

## 1. Setup

- Set: the 30 triage cases of the agent-decided set with repository snapshots (`gsd-core-maintainer-set-triage-context-leakfree`, `ownerReviewed: false`), SHA256 `d897b47ab784f51afa6f8e128a9208a2bf582b0515b0c314085b3e142e615056`. Every case had a snapshot, so every case could carry citations: the skill applies to all 30.
- Model: the one listed ready at `http://127.0.0.1:11234/v1`, `--context-limit 1048576`, runner OpenCode 2.4.1, Chat Completions. The endpoint reports no version or digest (`identity.source: none`), so it is not shown that the weights were the same as in earlier reports.
- Code: `main` at 4799bc0 for the old-description arm; 4799bc0 plus the one-line description change (b1fafe0) for the other two arms. The no-skill arm ran the b1fafe0 code with no skill assigned, so the description is never read there.
- Policy: each arm read the pool from a local scratch ref (never pushed) that differs from `main`'s `.github/warden.yml` in the model line and, for the two skill arms, in `runtime.skills: { triage: [triage-citation-form] }`.
- Skill digests offered: old description `474a0889221386b829f999990e23a9a7bb0c6b75de0673cbd7ba5b67f11cff31`, new description `c000354b555c0d4880d3c490de2461638d5f0fa9e89cd6872375d165efa5e946`. The description is the only change between them.
- No output limit, attempt cap or budget was set.
- The arms ran concurrently, so wall times are not comparable with a sequential run.

## 2. Results

| Measure | No skill | Old description (mandate) | New description (offer) |
|---|---|---|---|
| Skill offered | 0 of 30 | 30 of 30 | 30 of 30 |
| Skill loaded by the model | n/a | 7 of 30 | 3 of 30 |
| Triage agreement | 22 of 30 | 19 of 30 | 20 of 30 |
| Accepted | 30 of 30 | 30 of 30 | 30 of 30 |
| Replies rejected for a citation | 6 (in 6 cases) | 12 (in 8 cases) | 7 (in 7 cases) |
| Replies rejected for another reason | 2 | 3 | 5 |
| First reply accepted | 22 of 30 | 19 of 30 | 21 of 30 |
| Sessions | 30 | 31 | 30 |
| Citations in accepted results | 161 | 203 | 201 |
| Model turns, median / total | 13 / 471 | 17 / 543 | 18 / 556 |
| Tool calls, median / total | 24 / 810 | 28 / 922 | 28 / 943 |
| Largest input tokens in one request, median per session | 11594 | 12154 | 13445 |
| Largest output tokens in one request, median per session | 5926 | 4695 | 5712 |
| Prompt characters, median | 8951 | 8951 | 8951 |
| Sum of case wall time | 265 min | 264 min | 266 min |

The other rejection reasons were unparseable JSON (1, 1, 5) and a schema error on `proposal` or `environmentProblem` (1, 2, 0).

### Where the skill was loaded

| Arm | Sessions that loaded it | Matched | With a citation rejection | Sessions that did not | Matched | With a citation rejection |
|---|---|---|---|---|---|---|
| Old description | 7 | 4 | 1 | 23 | 15 | 7 |
| New description | 3 | 2 | 1 | 27 | 18 | 6 |

Not determined: whether, in the two loaded sessions with a citation rejection, the load came before or after the rejected reply.

### Cases whose agreement differs from the no-skill arm

- issue-5321: matched with no skill; no match in both skill arms (loaded under the old description, not loaded under the new).
- issue-5726: matched with no skill; no match in both skill arms (loaded in neither).
- issue-5494: matched with no skill and under the new description; no match under the old (not loaded).

In four of these five skill-arm sessions the skill was not loaded, so the report does not attribute the lower agreement to the skill's text. The cause is not established.

## 3. What this shows and does not show

- **Shown:** offering the skill did not lower citation rejections on this set and model. Under the old description they doubled (6 to 12); under the new they were about the same (6 to 7).
- **Shown:** the model seldom loads the skill when it is offered: 7 of 30 and 3 of 30. The reworded description, which decision 8 requires, was loaded less often than the mandate.
- **Shown:** both skill arms cost more: about 15% to 18% more model turns and 14% to 16% more tool calls in total.
- **Not shown:** that the skill's body is useless when read. Ten loaded sessions across two arms is too few to judge it.
- **Not shown:** that the agreement differences (22, 19, 20) are an effect of the skill; they are within what one run per arm can produce.

## 4. Decision under issue 314's acceptance

The skill did not help, so no pull request assigns it in `.github/warden.yml`. The description is reworded as decision 8 requires, and the skill stays built in and unassigned.

## 5. Per-case numbers

Columns per arm: matched, skill loaded, citation rejections, other rejections, citations in the accepted result, model turns, tool calls.

| Case | No skill: M | L | CR | OR | Cit | Turns | Tools | Old: M | L | CR | OR | Cit | Turns | Tools | New: M | L | CR | OR | Cit | Turns | Tools |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| issue-4869 | yes | n/a | 1 | 0 | 6 | 10 | 16 | yes | no | 1 | 0 | 3 | 22 | 33 | yes | no | 1 | 0 | 8 | 18 | 31 |
| issue-5004 | yes | n/a | 0 | 0 | 6 | 14 | 23 | yes | yes | 0 | 0 | 11 | 23 | 43 | yes | no | 0 | 0 | 6 | 21 | 41 |
| issue-5061 | no | n/a | 0 | 0 | 3 | 22 | 37 | no | yes | 1 | 0 | 6 | 19 | 32 | no | no | 1 | 0 | 5 | 13 | 20 |
| issue-5189 | yes | n/a | 0 | 0 | 5 | 8 | 13 | yes | no | 0 | 0 | 7 | 15 | 24 | yes | no | 0 | 0 | 4 | 7 | 9 |
| issue-5321 | yes | n/a | 0 | 0 | 6 | 13 | 17 | no | yes | 0 | 0 | 7 | 17 | 28 | no | no | 0 | 0 | 6 | 18 | 26 |
| issue-5451 | no | n/a | 1 | 0 | 3 | 18 | 28 | no | no | 0 | 0 | 4 | 11 | 20 | no | no | 0 | 0 | 4 | 17 | 26 |
| issue-5553 | yes | n/a | 0 | 0 | 5 | 12 | 20 | yes | no | 0 | 1 | 5 | 21 | 31 | yes | no | 0 | 0 | 9 | 19 | 31 |
| issue-5726 | yes | n/a | 0 | 0 | 7 | 19 | 32 | no | no | 0 | 0 | 8 | 31 | 47 | no | no | 0 | 0 | 10 | 22 | 39 |
| issue-5857 | yes | n/a | 0 | 0 | 4 | 11 | 17 | yes | yes | 0 | 0 | 8 | 13 | 20 | yes | yes | 0 | 0 | 7 | 9 | 15 |
| issue-5960 | yes | n/a | 1 | 0 | 7 | 21 | 36 | yes | no | 0 | 0 | 12 | 26 | 42 | yes | no | 1 | 0 | 7 | 18 | 30 |
| issue-2856 | yes | n/a | 0 | 1 | 9 | 18 | 34 | yes | no | 0 | 0 | 7 | 16 | 28 | yes | no | 0 | 0 | 13 | 19 | 30 |
| issue-3241 | yes | n/a | 0 | 0 | 8 | 12 | 24 | yes | no | 0 | 0 | 6 | 16 | 30 | yes | no | 0 | 0 | 6 | 25 | 46 |
| issue-3534 | yes | n/a | 0 | 0 | 7 | 24 | 40 | yes | no | 0 | 0 | 7 | 24 | 42 | yes | no | 0 | 0 | 5 | 20 | 37 |
| issue-4039 | yes | n/a | 0 | 0 | 3 | 13 | 24 | yes | yes | 0 | 0 | 7 | 11 | 20 | yes | no | 0 | 0 | 5 | 9 | 17 |
| issue-4521 | yes | n/a | 0 | 1 | 4 | 12 | 24 | yes | no | 1 | 0 | 6 | 17 | 28 | yes | no | 0 | 0 | 6 | 19 | 37 |
| issue-5560 | yes | n/a | 0 | 0 | 6 | 11 | 23 | yes | no | 0 | 0 | 7 | 12 | 25 | yes | no | 0 | 0 | 7 | 16 | 26 |
| issue-73 | no | n/a | 1 | 0 | 4 | 7 | 12 | no | no | 4 | 0 | 9 | 23 | 43 | no | no | 1 | 0 | 6 | 9 | 17 |
| issue-1451 | yes | n/a | 1 | 0 | 8 | 20 | 42 | yes | no | 1 | 0 | 9 | 18 | 31 | yes | no | 0 | 4 | 3 | 18 | 26 |
| issue-2613 | yes | n/a | 0 | 0 | 6 | 10 | 18 | yes | no | 0 | 1 | 9 | 11 | 18 | yes | no | 0 | 0 | 6 | 15 | 28 |
| issue-2696 | no | n/a | 0 | 0 | 6 | 49 | 77 | no | no | 0 | 0 | 7 | 33 | 50 | no | yes | 0 | 0 | 4 | 49 | 77 |
| issue-3340 | no | n/a | 0 | 0 | 5 | 16 | 28 | no | yes | 0 | 0 | 5 | 18 | 31 | no | no | 0 | 0 | 5 | 17 | 28 |
| issue-4027 | no | n/a | 0 | 0 | 6 | 12 | 30 | no | no | 2 | 0 | 8 | 17 | 41 | no | no | 1 | 0 | 11 | 16 | 35 |
| issue-4884 | yes | n/a | 0 | 0 | 4 | 19 | 30 | yes | no | 1 | 0 | 9 | 17 | 28 | yes | no | 0 | 0 | 8 | 15 | 28 |
| issue-5494 | yes | n/a | 1 | 0 | 5 | 20 | 37 | no | no | 0 | 0 | 7 | 25 | 44 | yes | no | 0 | 0 | 8 | 20 | 33 |
| issue-1650 | yes | n/a | 0 | 0 | 6 | 17 | 28 | yes | no | 0 | 1 | 6 | 18 | 29 | yes | no | 0 | 0 | 9 | 38 | 57 |
| issue-2167 | yes | n/a | 0 | 0 | 5 | 12 | 19 | yes | no | 0 | 0 | 5 | 15 | 25 | yes | no | 0 | 0 | 8 | 15 | 27 |
| issue-2052 | yes | n/a | 0 | 0 | 2 | 13 | 21 | yes | yes | 0 | 0 | 4 | 12 | 20 | yes | yes | 1 | 0 | 7 | 17 | 28 |
| issue-3553 | no | n/a | 0 | 0 | 5 | 7 | 11 | no | no | 0 | 0 | 6 | 10 | 16 | no | no | 0 | 1 | 5 | 12 | 20 |
| issue-3580 | yes | n/a | 0 | 0 | 5 | 14 | 22 | yes | no | 0 | 0 | 5 | 15 | 24 | yes | no | 0 | 0 | 5 | 19 | 32 |
| issue-47 | no | n/a | 0 | 0 | 5 | 17 | 27 | no | no | 1 | 0 | 3 | 17 | 29 | no | no | 1 | 0 | 8 | 26 | 46 |
