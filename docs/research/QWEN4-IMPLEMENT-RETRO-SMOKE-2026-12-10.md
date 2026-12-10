# Implement and Retro smoke run on Qwen4 (issue #313, W-68 item 1)

**Domain:** Whether Warden's Implement and Retro tasks produce a valid result on the pool model `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` through the real OpenCode runner, or a recorded diagnostic with finish reason and token counts. This is exit criterion 1 of the 2026-12-05 restart plan, left open there because both tasks failed with one missing `}`.
**Run:** 2026-12-10, 01:36 to 01:41 EST, two runs of each task, one after the other.
**Confidence:** HIGH for the counts (read from the run outputs and the per-session records). LOW for repeatability: two runs per task, one tiny fixture.

> **Result: both tasks produced a valid result in both runs.** The missing-brace reply recurred once, in the second Retro run, with finish reason `stop`; the runner's repair turns recovered it. Measurement only: not a qualification run. Numbers only; prompts and replies stay outside the repository.

## 1. Setup

- Harness: `main` at cf33adf, OpenCode 2.4.1, Node 26, inside the test environment of `packages/warden/test/cli-env.ts` (simulated GitHub, local outbox, Seatbelt). Nothing reached GitHub.
- Model: listed `loaded: true`, state ready, `context_length` 1048576 at `http://127.0.0.1:11234/v1`. The listing has no version or digest, so the run records identity source `none`.
- Config: `runtime.modelPool` names the model; no `runtime.endpoints`, so the built-in `mlx-serve` endpoint is used. `--context-limit 1048576` was passed; without it the context-window conformance check fails. No output limit, attempt cap, timeout or budget was set (`attempts.max: null`).
- Script: a copy of `proof/p4-implement/live-implement.ts` without its 25 minute watchdog, followed by `warden run --task retro` in the same environment. Fixture: a two-file repository whose `sumTo(n)` loop excludes `n`, one tracked issue, one verify check (`node --test`).
- Session figures come from a measurement-only wrapper around the runner's `run` and the runner's own opt-in trace events, because `warden run --json` carries no finish reason or token counts (section 3).

## 2. Results

| Run | Task | Outcome | Sessions | Model turns | Tool calls | Rejected replies | Finish reason | Largest input / output tokens in one request | Wall time |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Implement | `prepared`, verify check passed | 2 (test, fix) | 8 + 5 | 11 + 5 | 0 | `stop`, `stop` | 2882 / 3077, 5927 / 704 | 122.7 s |
| 1 | Retro | `no-change` | 1 | 1 | 0 | 0 | `stop` | 1606 / 450 | 8.7 s |
| 2 | Implement | `prepared`, verify check passed | 2 (test, fix) | 5 + 8 | 6 + 9 | 0 | `stop`, `stop` | 2884 / 1327, 4775 / 1363 | 85.6 s |
| 2 | Retro | `no-change` | 1 | 3 | 0 | 2 | `stop` | 1604 / 1166 | 20.9 s |

- Implement, both runs: one attempt, a local branch `warden/bug-3` in the outbox, evidence `sufficient: true`. Nothing was published (the ceiling grants no write credentials).
- Retro, run 2, the two rejected replies:
  1. unparseable, 685 characters: the object ended one `}` early ("unclosed 1, missing '}' at end of 685 chars");
  2. schema: `proposals` required at the root, and `proposals` not allowed inside `noChange`.
  The third reply was accepted.
- Retro had data only because Implement ran first in the same environment. Retro on an empty instance returns `no-data` without calling the model; that path was not run.

## 3. What this shows and does not show

- **Shown:** Implement and Retro complete on the pool model at this commit. The restart plan's exit criterion 1 holds for all four tasks (triage and review are covered by the replays).
- **Shown:** the missing-brace reply is still produced by the model through OpenCode (1 of the 4 Retro replies across the two runs; finish reason `stop`, 685 characters, far below any limit), and one repair round fixed the brace. The cause is not established. This is the capture ADR 0033's "A/B by replay" section asks for before the structured-output arm.
- **Gap found:** `warden run` does not report or store a session's finish reason or token counts. Replay reports carry them; a live run does not. The issue's "recorded diagnostic with finish reason and token counts" was met here only through the measurement wrapper. **Closed the same day:** `warden run` now stores each session in the instance's `sessions.jsonl` and names it in the run's result (`runner/session-record.ts`); a third run of this smoke showed three sessions recorded, all `stop`.
- **Not shown:** behaviour on a real repository or a larger change; repeatability beyond two runs; anything about quality of the Retro verdict.
- **Not determined:** why the second run's trace holds duplicated reply events for one Implement session.
