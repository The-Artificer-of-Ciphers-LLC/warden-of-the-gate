# Each pool model has one interaction profile, recorded in qualification and verdict provenance

- **Status:** Open, revised as evidence arrives (2026-12-04). Nothing here changes behavior until the code does. ADR 0031 is unused.
- **Date:** 2026-12-04
- **Research:** [Qwen4 interaction profile](../research/QWEN4-INTERACTION-PROFILE.md)
- **Builds on:** [ADR 0006](0006-agentrunner-adapter-seam.md) (AgentRunner seam), [ADR 0007](0007-local-first-model-pool.md) (model pool), [ADR 0010](0010-yaml-business-rules.md) (one home per setting), [ADR 0018](0018-measured-not-estimated.md) (measured, not estimated), [ADR 0022](0022-new-model-starts-paused.md) (qualification), [ADR 0028](0028-output-rules-written-once-and-checked.md)

## Context

**Current implementation and evidence:** the settings that decide how Warden talks to a model are in four places. `runtime.sampling` in `warden.yml` is keyed by a `modelPool` id and written to the OpenCode model `body`. The context window and output cap are `--context-limit` and `--output-limit` flags typed on each run. ADR 0022 says a qualification covers "thinking or reasoning mode and effort, sampling temperature, and the harness's context compaction setting", but no field stores the first of these. Structured output is prompt-driven everywhere (`outputContract`, then `extractJson`, then Ajv). Known quirks live in research notes.

The smoke run on `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` found implement and retro replies failing on a missing closing brace, no `response_format` sent although the server lists `json_schema` and documents token-level grammar decoding, and a reasoning effort that was never named (the server applies `high`; observed). Qwen3.8 on the same server defaulted to `low`. Two models on one harness need different words for the same setting (`xhigh/high/low/off` in the template against `xhigh/medium/low`), and a wrong word is refused by the template or silently translated by the server. Verified 2026-12-04 on the live server: the HTTP field takes `none`, not `off`, to turn thinking off (`off` quietly became `high`), so the word the profile stores must be paired with the channel it is sent through (decision 1, `sentVia`).

A second verification pass (research note, "Verified versus claimed") measured `response_format` on this model: it works and the model thinks first, but the token grammar is skipped whenever the request declares `tools`, and 20 long retro-shaped replies (10 prompt-only, 10 with the schema) all came back complete, so the brace failure was not reproduced and the grammar is not yet shown to fix it.

One run's evidence is not a design. This ADR is justified by the gap between ADR 0022's rule and its record, not by the brace failure, whose cause is unproven.

## Proposed decisions

1. **One profile per `modelPool` id**, in `warden.yml` beside `runtime.sampling` (ADR 0010: one home), replacing nothing:
   - `reasoning`: `{ effort: <the model's own word> | default | off, sentVia: chat-template-kwarg | reasoning_effort | enable_thinking | none }`, so the word is the model's, not Warden's, and "off" is stored as intent and rendered per channel (`none` or `enable_thinking: false` on this server);
   - `reasoning.kwarg` (WP-3 amendment, 2026-12-05): when `sentVia` is `chat-template-kwarg`, the profile also names the template variable that carries the word (sent as `chat_template_kwargs.<kwarg>`). Which variable a server's template reads is that server's fact and no document the project holds names it for any model, so it is a profile field and Warden code carries no model-specific name; a kwarg channel without it is refused by policy (`profile.kwarg-unnamed`). "off" is rendered `none` on the `reasoning_effort` field, `off` in a kwarg, `enable_thinking: false` on that channel. The profile's effort, window, sampling and structured-output mode now reach the request (`runner/opencode.ts`), and one configuration key (model, harness major, effort, sampling, structured-output method) is built by `configurationKey` and used by provenance, the replay manifest and `warden status`;
   - `structuredOutput`: `prompt-only` (today) or `json-schema` with the target (`body.response_format` at the model entry, or OpenCode's SDK `format`), and which tasks it applies to (never counted on for a request that carries tools: the server skips the grammar then and only adds a prompt instruction);
   - `window`: context and output cap, replacing the per-run flags when set; a flag still overrides and the override is recorded;
   - `sampling`: the existing block, moved or aliased, not duplicated;
   - `notes`: free text for quirks, each cited and marked verified or claimed.
   Unset keys send nothing, as sampling does today. A profile for an id not in the pool is refused at load, as sampling is.
2. **A profile change is a new configuration** under ADR 0022: the reasoning effort, the structured-output method and the sampling are part of the qualification identity; the window and notes are not (they do not change what the model does). A new model still starts paused.
3. **Provenance records the effective profile.** Each run and each verdict records the profile digest and the values actually sent (and, where the server reports it, the effort it applied), next to the harness version in `runner/provenance.ts`. A verdict made under a profile that differs from the qualified one stays out of auto-merge, the same as any unqualified configuration.
4. **Structured output is chosen by replay, not preference.** The A/B below runs before `json-schema` becomes a qualified setting for any model. A grammar-constrained reply is validated by Ajv exactly as a prompt-only reply is; the grammar never replaces the check (the server lists only part of JSON Schema and opens its mask on a dead state).

## Proposed amendment (2026-12-09): effort is always named, and is the first lever

Research: [Martin, "Unhobbling agent harnesses"](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md), checked against Anthropic's [effort](https://platform.claude.com/docs/en/build-with-claude/effort) and [Opus 5.5 migration](https://platform.claude.com/docs/en/models/opus-5-5/migration-guide) docs.

5. **Always send a recorded effort; never rely on a server or API default.** Defaults differ by model and move between releases: Qwen3.8 on mlx-serve applied `low` and Qwen4 `high` (Context above); on Anthropic's API the default is `medium` for Opus 5.5 and `high` for the models before it, and Opus 4.8 and earlier run without thinking unless asked. A profile whose effort is `default` cannot be stepped up by the loop monitor either: it stops for the owner instead (`implement/slice.ts`). A pool model that runs without a named effort is reported in `warden status` as running on an unknown effort.
6. **Shallow work: raise effort before adding text.** When replay shows a task's replies are shallow or stop early, the first arm is a higher effort on the same prompt, then a stop named in the prompt ("do not stop at the first finding"), and only then other prompt text. The loop monitor already does the first of these for repeated state.
7. **A model whose thinking cannot be turned off refuses an `off` profile at load.** Opus 5.5 refuses a request that disables thinking.
8. **Per-task starting effort is a profile field chosen by replay** (owner question 4 below), so Triage, Review and Implement can start at different words. A pace line (finish quickly, or use the resources available) is a prompt-text arm, replayed like any other (ADR 0028 amendment).

The words and channels stay the model's own (decision 1); nothing here maps Claude's levels onto another model's.

Built in #311 (W-66): decision 5 as a `warden status` line for every pool model with no named effort (unset, or `default`) and a per-session record of the word sent; decision 7 as `reasoning.canTurnOff: false`, which refuses `off` when `warden.yml` loads; decision 8 as `reasoning.perTask`. Decision 6 is a replay method and has no code.

First effort arm, 2026-12-10 ([report](../research/QWEN4-TRIAGE-EFFORT-HIGH-LOW-REPLAY-2026-12-10.md), issue 313), bearing on owner question 4: Triage on the same 30 cases at `high` and at `low` agreed with the recorded decisions in 21 and 22 cases (paired difference −0.03, 95% interval −0.10 to +0.03); `high` used 534 model turns and 923 tool calls against 446 and 767. One run per arm, Triage only, and the request on the wire was not captured, so no starting effort is chosen from it. Five later runs of the unchanged prompt at `high` used 472 to 580 turns, and a paired interval that excludes zero occurred between runs that differed in nothing ([variation report](../research/QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md)), so the turn and tool-call difference above is the size of run-to-run variation.

## A/B by replay (ADR 0018)

- **Arms:** `prompt-only` and `json-schema` on the same replay set, model, harness version, effort and sampling; one variable changes.
- **First step, before any arm:** capture the exact request, reply and finish reason of a failing run and replay that request N times against the server; the direct smoke (10 prompt-only and 10 schema-constrained retro-shaped replies, all complete and valid) did not reproduce the failure, so an A/B on a failure that does not recur measures nothing. **Captured 2026-12-10** ([smoke report](../research/QWEN4-IMPLEMENT-RETRO-SMOKE-2026-12-10.md)): through OpenCode 1 of 4 Retro replies lacked its closing brace, with finish reason `stop` at 685 characters, so it was not a length cut; one repair round fixed it. The cause is not established.
- **Order:** the tool-less task first (retro, and only if OpenCode sends no `tools` field for a session with none allowed; unchecked), then the final reply of a session that used tools. A tool-carrying request is not a grammar arm: the server skips the mask there (verified), so that arm would test only the prompt instruction (4 of 10 bare JSON after a tool result in the smoke).
- **First arm run 2026-12-10** ([report](../research/QWEN4-RETRO-STRUCTURED-OUTPUT-AB-2026-12-10.md), issue 313): the failure recurs through OpenCode (13 `prompt-only` replies in 30 Retro runs ended with an unclosed brace), a Retro session request carries no `tools` field (observed), and the first reply was valid and fit the schema in 30 of 30 `json-schema` runs against 16 of 30. `json-schema` took 2.8 times the median wall time. Verdict quality was not measured and the MTP and PLD arm could not be run per request, so nothing is adopted.
- **Metrics:** first-reply valid-JSON rate, repair-round rate, schema-misfit rate after Ajv, finish reason, tokens and wall time, reported per task. Defect recall and finding precision are reported beside them so a well-formed reply is never counted as a better judgment.
- **Rerun with MTP and PLD off, 2026-12-10** (same report, section 6): on a server started with `--no-mtp --no-pld`, 5 unclosed-brace replies in 30 `prompt-only` runs and a valid, schema-fitting first reply in 23 of 30 against 30 of 30 for `json-schema`. The failure is not only an effect of speculation, and neither is the difference between the arms. The first run's MTP and PLD state is unknown, so the effect of turning them off is not measured.
- **Speculation control:** the server already turns MTP and PLD off under a grammar (source), so the arms differ in speculation as well as in the mask; repeat the prompt-only arm with MTP and PLD off to separate the two.
- **Verdict:** `json-schema` is adopted for a model and task only when the valid-JSON rate rises and recall and precision do not fall, outside the scorecard's limits. An arm with fewer cases than the set's minimum cannot qualify (ADR 0027).
- **Follow-ups from the first arm, not applied** ([report](../research/QWEN4-RETRO-STRUCTURED-OUTPUT-AB-2026-12-10.md), section 5): Retro's schema could state "proposals or noChange, not both" (`oneOf`), because two `json-schema` replies fit the schema and then failed Retro's own check; the `noChange` shape accounts for all 12 `prompt-only` schema misfits, so the prompt's description of it is read before any mode changes.

## Alternatives

- **Keep flags and notes.** Cheapest; leaves ADR 0022's rule with no record and lets a quiet default change (Qwen3.8 `low`, Qwen4 `high`) alter qualified behavior unseen.
- **A global setting.** Rejected: the effort words differ per model.
- **Trust the server's capability list.** Rejected: `capabilities` says the server can constrain output, not that Warden's schemas, thinking and tools combine correctly.

## Questions for the owner

1. Is one profile per pool id the right unit, or one per endpoint-and-model pair once the endpoint registry exists (MODEL-CONNECTIONS)?
2. May the profile replace `--context-limit`, or must the operator keep typing it? *Built (WP-3): the profile holds the window; the flag overrides it and is recorded.*
3. Is "never constrain a request that carries tools until measured" the right starting rule?
4. Which effort does the Qwen4 qualification use: the server's default `high`, or a lower one chosen from replay? *In use since 2026-12-09: `high`, named in `.github/warden.yml`. The only comparison (2026-12-10) shows no difference.*
5. Is a tool-session final reply worth a different mechanism (a tool-less final request carrying the schema, or OpenCode's `StructuredOutput` tool through the v2 SDK), given the server's grammar does not apply while tools are declared?
