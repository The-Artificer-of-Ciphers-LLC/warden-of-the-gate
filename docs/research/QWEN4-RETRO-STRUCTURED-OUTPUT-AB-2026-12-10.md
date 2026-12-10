# Retro on Qwen4: `prompt-only` versus `json-schema` structured output (issue #313, W-68 item 2)

**Domain:** The first arm of ADR 0033's "A/B by replay": the tool-less task (Retro) on the pool model `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`, with the structured-output mode as the only variable.
**Run:** 2026-12-10, 30 live `warden run --task retro` runs per arm through OpenCode 2.4.1, interleaved (A, B, A, B, ...) in one test environment.
**Confidence:** HIGH for the counts (recomputed from the per-run rows). LOW for anything about the quality of the Retro verdicts: it was not measured.

> **Result: with `json-schema`, every first reply was valid and fit the schema (30 of 30); with `prompt-only`, 16 of 30 did.** `json-schema` used about three times the wall time and ten times the reasoning tokens, and two of its accepted replies failed Retro's own cross-field check. Nothing is adopted here: ADR 0033's verdict also needs recall and precision, which this arm does not measure. Numbers only; prompts and replies stay outside the repository.

## 1. Setup

- Harness: `main` at 95ffab4, inside the test environment of `packages/warden/test/cli-env.ts` (simulated GitHub). One Implement run seeded the instance so Retro had data; Retro's prompt was 4009 characters in all 60 runs.
- Model: listed `loaded: true`, state ready, `context_length` 1048576. `--context-limit 1048576`. No effort, sampling, output limit, attempt cap or budget set; the same in both arms.
- Arms: `runtime.profiles.<model>.structuredOutput` set to `{ mode: prompt-only }` or `{ mode: json-schema, target: response_format }`. The mode is chosen only by the profile; there is no flag.
- A loopback recording proxy sat between Warden and the server (given as `--model-url`) and logged each request's top-level keys, never message text.

## 2. What ADR 0033 left unchecked, now observed

- **A Retro session request carries no `tools` field** (84 of 84 session requests). The server's grammar path is therefore reachable for Retro. The conformance preflight sends a separate one-tool probe; that is not the session.
- **`json-schema` sends `response_format: { type: json_schema, ... }`** on every session request of that arm (30 of 30); `prompt-only` sends none (0 of 54).
- **The missing-brace failure recurs through OpenCode.** The earlier direct-to-server smoke (`QWEN4-INTERACTION-PROFILE.md`) saw none in 20 long replies; here 13 `prompt-only` replies ended with an unclosed brace. The A/B therefore measures a failure that exists.

## 3. Results

| Measure | `prompt-only` | `json-schema` |
|---|---|---|
| Runs | 30 | 30 |
| Session result accepted | 27 | 30 |
| Run ended with exit code 0 | 27 | 28 |
| First reply valid JSON | 20 | 30 |
| First reply valid and fitting the schema | 16 | 30 |
| Runs with at least one repair round | 14 | 0 |
| Rejected replies, total | 27 | 0 |
| of which unparseable | 15 (13 unclosed brace, 2 other) | 0 |
| of which schema misfit | 12 | 0 |
| Finish reason | `stop` 30 | `stop` 30 |
| Model turns, median / max | 1 / 6 | 1 / 1 |
| Largest input tokens in one request, median | 1607 | 2067 |
| Largest output tokens in one request, median / max | 799 / 3944 | 2588.5 / 22913 |
| Reasoning tokens of the last turn, median | 225 | 2450.5 |
| Wall time per run, median / max | 14.6 s / 45.0 s | 41.2 s / 320.1 s |
| Outcomes | no-change 26, proposed 1, rejected 3 | no-change 25, proposed 3, rejected 2 |

- The three `prompt-only` failures were not recovered by the repair rounds (2 unparseable, 1 schema).
- The 12 schema misfits were all the same two shapes: `proposals` missing at the root, or extra properties inside `noChange`.
- The two `json-schema` failures were accepted by the schema and then refused by Retro's own check ("proposals and no-change cannot both be given"). The schema does not express that rule, so a grammar cannot enforce it.
- "Fitting the schema" is the runner's own check of the reply, not an independent validation.

## 4. What this shows and does not show

- **Shown:** on the tool-less task, the grammar removes the malformed and misfitting replies and the repair rounds with them.
- **Shown:** it costs time. The median run took 2.8 times as long, and the model reasoned about ten times as many tokens before answering. The cause was not investigated.
- **Shown:** the end-to-end gain is small on this fixture: 28 usable runs against 27.
- **Not shown:** whether the verdicts are as good. The outcome mix differs (3 proposed against 1) and no ground truth exists for this fixture, so recall and precision are not measured. ADR 0033 does not adopt `json-schema` without them.
- **Not run:** the `prompt-only` arm with MTP and PLD off. The server documents no per-request switch for either (PLD has only a server start flag) and Warden's profile sends no extra body fields; the server was not restarted. Whether MTP or PLD was active in these runs is unknown.
- **Not run:** the second step, the final reply of a session that used tools.
- One tiny fixture, one environment.

## 5. Follow-ups this points to

- Retro's schema could express "proposals or noChange, not both" (`oneOf`), so the grammar and the repair prompt both carry the rule. Not changed here.
- The `noChange` shape accounts for all 12 `prompt-only` schema misfits; the prompt's description of it is worth a look before any mode is changed.
