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
- **Run later the same day (section 6):** both arms again on a server started with `--no-mtp --no-pld`. Whether MTP or PLD was active in the runs of sections 2 to 4 is unknown: that server process had ended before its flags were read.
- **Not run:** the second step, the final reply of a session that used tools.
- One tiny fixture, one environment.

## 5. Follow-ups this points to

- Retro's schema could express "proposals or noChange, not both" (`oneOf`), so the grammar and the repair prompt both carry the rule. Not changed here.
- The `noChange` shape accounts for all 12 `prompt-only` schema misfits; the prompt's description of it is worth a look before any mode is changed.

## 6. Rerun with MTP and PLD off (2026-12-10, 10:41 to 11:20 EST)

ADR 0033's speculation control asks for the `prompt-only` arm again with MTP and PLD off. The owner had restarted the server with both off; the same script was run unchanged, so both arms were repeated, 30 runs each, interleaved.

- Server state, observed: the mlx-serve process started 2026-12-10 06:30:08 EST with `--no-mtp --no-pld`; `/props` read before and after the run gives `mtp.loaded: false`, `mtp.default_on: false`, `pld.default_on: false`, server version 26.12.2.
- Code: `main` at 7e608c7. `packages/` is unchanged since the first run's commit (f082be1); the commits between change documents only.
- Everything else as in section 1. The seeding Implement run was `prepared`.

| Measure | `prompt-only`, first run | `prompt-only`, MTP and PLD off | `json-schema`, first run | `json-schema`, MTP and PLD off |
|---|---|---|---|---|
| First reply valid JSON | 20 of 30 | 26 of 30 | 30 of 30 | 30 of 30 |
| First reply valid and fitting the schema | 16 of 30 | 23 of 30 | 30 of 30 | 30 of 30 |
| Runs with a repair round | 14 | 7 | 0 | 0 |
| Rejected replies, unclosed brace | 13 | 5 | 0 | 0 |
| Rejected replies, schema misfit | 12 | 6 | 0 | 0 |
| Runs ending with exit code 0 | 27 | 28 | 28 | 28 |
| Finish reason `stop` | 30 of 30 | 30 of 30 | 30 of 30 | 30 of 30 |
| Wall time per run, median | 14.6 s | 16.0 s | 41.2 s | 32.8 s |
| Reasoning tokens of the last turn, median | 225 | 541 | 2450.5 | 1758 |
| Session requests carrying `tools` | 0 of 54 | 0 of 40 | 0 of 30 | 0 of 30 |

The runs that ended with exit code 1 in the rerun: `prompt-only`, one run that failed on a reply that was not JSON and one proposal citing evidence not in the packet; `json-schema`, two replies refused by "proposals and no-change cannot both be given", the same check and the same count as in the first run.

- **Shown:** the unclosed-brace failure still occurs with MTP and PLD off (5 rejected replies in 30 `prompt-only` runs). Speculative decoding is not its only cause.
- **Shown:** with speculation off in both arms, `json-schema` still gave 30 of 30 valid first replies against 23 of 30, so the difference between the arms is not only a difference in speculation.
- **Shown:** `json-schema` was again slower (2.05 times the median wall time) and used more reasoning tokens (3.2 times the median).
- **Not shown:** that turning MTP and PLD off reduced the failures. The first run's MTP and PLD state is unknown, and 16 against 23 of 30 is one pair of runs on different server processes.
- **Unchanged:** nothing is adopted; verdict quality is still not measured.
