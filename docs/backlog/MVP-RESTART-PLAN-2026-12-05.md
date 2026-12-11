# MVP restart plan (2026-12-05)

> **Superseded by [MVP-PLAN-2026-12-09](MVP-PLAN-2026-12-09.md).** Kept as history: its work packages are built except WP-9 steps 2 to 4 and WP-14, and its owner decisions carry forward there.

Basis: main cf5f81d (PR 193 merged) plus uncommitted docs in the working tree. Planning only; nothing here is built. Executable by independent worker agents (sonnet level). Sources are cited as `file:line` on main; "triage" means the per-issue backlog triage of 2026-12-04 (58 W-issues, scratchpad copy `/private/tmp/claude-501/s/252143409228/scratchpad/backlog-triage.md`).

Not read in full for this plan: TALK-FRIEDMAN/JAIN/KUMAR/CEFALU bodies (their effect is taken from the PRD [F]/[J] text, ADR 0015/0032 and the SUMMARY "Validation pass 2026-12-04"), AGENT-HARNESS-EVALUATION, REPLAY-AGREEMENT-CAUSES, the implementation plan P0-P7 bodies. A worker that touches those areas reads them first.

## 0. Alpha rule (owner, 2026-12-05)

Owner: "i do not accept anything ... we're in active alpha development and the ADRs are fluid as we test through and make sure they're right before they're locked in."

- No ADR needs an owner "accept". ADRs 0028, 0029, 0030, 0032, 0033 and the ADR 0015 amendment stay **Proposed** working drafts. Work packages implement against the Proposed text and PRD [F]/[J]/[D]/[M]/[O]/[C] as it stands. ADRs already marked Accepted (0014, 0015 body, 0016, 0020-0022, 0026, 0027) are unchanged.
- Each work package names the ADR/PRD passage it **tests** and a **falsification condition**: the measurement or test result that makes the implementing agent amend or drop that text in the same PR (ADR 0018: measured, not estimated). An ADR is "locked" only by the owner later; no package waits for that.
- A falsification result is reported in the PR body ("ADR n passage X: held / amended / dropped, evidence") and the ADR text is edited in that PR. The owner's merge of the PR is review, not ratification.
- Wording fix, in scope for WP-D: ADR 0028 status ("merging is the owner's yes") and PRD line 710 ("[O] remain open") contradict each other. Under the alpha rule both become "Proposed working draft; implemented and under test".
- The model rules still bind every package: the agent never changes the model, never pulls models, never touches LM Studio. Qwen4 (`ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`) is served at 127.0.0.1:11234 for measurement runs, selected by `--model`/`--model-url` flags only. Changing the repo's `.github/warden.yml` pool (line 15 names `pipenetwork/Inkling-2-Mini-MLX-bf16`) is an owner decision (D1).

## 1. Delta table

Class: **MUST** = must-do for MVP restart; **WAIT** = can wait; **OWNER** = needs a real owner choice (section 4); **FIX-DOC** = contradicted or superseded, fix text.

| # | Source passage | What changes (code / config / tests / docs / backlog) | Class | WP |
|---|---|---|---|---|
| 1 | ADR 0033 d1-d3, Qwen4 note "Recommendations" | No per-model profile exists. `runtime.sampling` is the only per-model slot: `config/defaults.ts:42-43`, refused-at-load check `config/load.ts:49-51`; window is per-run flag `commands/common.ts:32-36`; effort and structured-output method recorded nowhere. Add `runtime.profiles[<poolId>]` (reasoning, structuredOutput, window, notes; sampling stays), record digest and values sent in provenance `runner/provenance.ts:10-13` (today tier, endpoint, model, harness only), print in replay manifest | MUST | WP-2, WP-3 |
| 2 | ADR 0033 d4, Qwen4 note "structured-output question" | Runner is prompt-only: `outputContract` appended at `runner/opencode.ts:222`, `extractJson` at `:67-71`, one repair round at `:281`; model entry `body` built at `:144-147` carries only sampling. Smoke run: implement and retro fail with one missing `}` (`extractJson` slices to the last inner brace). Add (a) diagnostics: finish reason, token counts, reply tail in the run record; (b) opt-in `response_format: json_schema` for tool-less tasks, Ajv still the gate; (c) the A/B replay arms | MUST | WP-1, WP-9 |
| 3 | ADR 0022 amendment (Accepted 2026-11-28): qualification covers effort, sampling, harness major | Rule exists, no record. Satisfied by row 1; plus `metrics/pilot.ts:19` must report which configuration a gate number belongs to | MUST | WP-3 |
| 4 | ADR 0030 d1 / PRD [M] (`PRD:440`) | Record tool surface per session; preflight fails closed on an unrecorded server/tool. Today only `REVIEW_REPO_TOOLS`/`IMPL_TOOLS` (`implement/slice.ts:50`, `triage/slice.ts:83`) and no record. Step 1 only: record the existing surface, no MCP adopted | MUST (record) / WAIT (MCP replay arms) | WP-10 |
| 5 | ADR 0030 d2-d3, MCP-CANDIDATES | Join/leave by replay, one-owner-per-fact table | WAIT (a docs table can ride WP-D) | WP-D |
| 6 | ADR 0028 d1-d3 (rule table, off-diff count, Triage snapshot) | Mostly built: `rules/table.ts`, replay `offDiff` (`replay/replay.ts:196,215`), Triage snapshot (`triage/slice.ts:78-83`). Left per #184 part 3: citation-to-snapshot validation, orientation block. ADR 0028 text still shows the old limit table (prompt 400/600/5 vs code) that the 2026-11-29 update removed | MUST (tick #184 1-2) / WAIT (orientation) / FIX-DOC (stale table) | WP-D, WP-12 |
| 7 | ADR 0028 ladder A/B/C/O (2026-12-04) | A vs B on dev half first. Needs Triage replay with and without orientation; no code exists | WAIT until Wave 3 measurement; build only the orientation block + flag (WP-12) | WP-12 |
| 8 | ADR 0028 / 0029 / PRD [D] date cut | Any context built for a replay case limited to that case's base commit. Cases carry `base`/`head` (`replay/replay.ts:27-29`); the pack reads `head` (`:192`); no history builder exists yet. Add the guard when the first history builder is written | WAIT (guard test only) | WP-13 |
| 9 | ADR 0028 amendment 2026-11-30 / PRD [C] (guard before call, validate after) | Capability test with a tool spy against OpenCode adapter; no new hook framework | WAIT (needs OpenCode capability spike; not an MVP blocker) | - |
| 10 | ADR 0029 (A/B/C graph options, bar vs patch alone) | Choose by measurement. Pack measured worse than none (2/14 vs 6/14). No build. Replace W-55 (#115) by this ADR's outcome | WAIT | - |
| 11 | ADR 0015 amendment / PRD [F] (blast radius is a claim) | `factory/pr-body.ts:19` prints `blastRadius` unlabelled; Triage proposal carries one (`triage/schema.ts:8,22`); `doorFor` already computes classes (`implement/slice.ts:65,249`). Label as claim; show derived boundary reach; "unavailable" never "none". SUMMARY notes "not verified that doorFor hits are printable without code change" | MUST (small) | WP-8 |
| 12 | ADR 0032 / PRD [J] step 1 (Retro candidate checks, read-only) | `retro/gather.ts` reads decisions, denials, escapes only; `dismiss-finding` stores free-text reason (`writer/protocol.ts:12`, `state/model.ts:92-93`). Build candidate list only; closed reason set is an owner scope choice (D6) | WAIT (after Wave 2; overlaps W-48) | WP-14 |
| 13 | ADR 0013 (Draft, pack worse than none) vs W-55 "ready" (#115) and ADR 0013's 60,000-char clamp | Check whether the clamp still exists after the 2026-11-29 limit removal (`runner/opencode.ts:34` says no cap); close W-55 | FIX-DOC | WP-D |
| 14 | MODEL-CONNECTIONS MC-1..9 all ruled (lines 153-166) | W-4 registry unbuilt: `defaults.ts:35` `modelPool:['local-default'], provider:'local'`; `MANDATORY` includes `runtime.provider=local` (`defaults.ts:69`); `config/policy.ts:60` "MVP inference is local-only". Contradicts rulings. Root of W-5..W-11, W-29, W-60, W-61 | MUST | WP-5, WP-6 |
| 15 | PRD [R] block (R-0) | Seven R-0 issues already hold merged code. One owner answer clears W-12..W-19, W-21, W-49 | OWNER D2 | Wave 4 |
| 16 | ADR 0023/0024 (Proposed 2026-11-26), A-23/A-24 | W-62/W-63 | OWNER D3 | Wave 4 |
| 17 | `.github/warden.yml:15` names Inkling; W-52 body (#112) cites deleted Sushi and LM Studio numbers | Repo config change | OWNER D1 / FIX-DOC | WP-D |
| 18 | ADR 0031 does not exist (0030 to 0032 gap) | No gate. Leave unused; say so in README ADR table | FIX-DOC | WP-D |
| 19 | PRD [O] table row (PRD:687) says "merging is the owner's yes"; PRD:710 says [O] still open; ADR 0028 "Owner decision: Pending" | Text contradiction; resolve per alpha rule | FIX-DOC | WP-D |
| 20 | Triage: 14 labels stale (W-8..W-11, W-27..W-29, W-31, W-41, W-42, W-50, W-59..W-61), #184 boxes, #63 tables, W-3 acceptance ("MC stay open"), W-6 scope (Messages + Open Responses per MC-4/5) | Tracker edits (GitHub writes by the worker, label-only plus comments) | MUST | WP-D |
| 21 | Beads/Dolt note, Kumar, Cefalu/Horthy | "No ADR justified" / "no decision change" | none | - |

## 2. Refactors forced, and what not to refactor

Do:
1. **Structured-output seam in the runner.** Move "how a final reply is obtained and parsed" behind one function in `runner/opencode.ts`/`runner/agent-runner.ts` that takes the task's `resultSchema`, the profile's `structuredOutput` mode and returns text + finish reason + token counts. `extractJson` gets a brace-balance diagnostic (reports "object closed N short") but is not made to auto-repair (a repaired reply would hide the failure the A/B measures).
2. **Profile as the one home** for effort, structured-output, window, sampling (ADR 0010 one-home). `runtime.sampling` is aliased, not duplicated. `--context-limit`/`--output-limit` stay as overrides and the override is recorded.
3. **Qualification identity**: one function that builds the configuration key (model, harness major, effort, sampling, structured-output method, tool-surface digest) used by provenance, replay manifest and `metrics/pilot.ts`. Without it ADR 0022 and ADR 0033/0030 each invent a key.
4. **Endpoint registry (W-4)**: replace `provider:'local'`/`modelPool` ids with registry entries (MC rulings) keeping a back-compat read of the old shape for one release; delete the `runtime.provider=local` MANDATORY entry and `policy.ts:60` rule.
5. **PR card/PR body**: split "claim" and "derived" blocks in `factory/pr-body.ts`.
6. **Stale docs/backlog** (row 20, 6, 13, 17, 18, 19).

Do NOT refactor: the writer/state machine (ADR 0012), merge gates (`merge/gates.ts`) beyond W-34/W-47 additions, replay scoring and the 90% bar (any change to the eval formula is an owner scope choice, D5), the rule table internals, the repair-round policy (one round, schema/parse failures only; ADR 0028), the ADR 0013 pack, any persistent store or Beads/Dolt, OpenCode adapter beyond the request body, `commands/run.ts` rename beyond W-5.

## 3. Work packages

Size: S (under 1 day of worker time), M (1-2 days), L (3+). "Measure" = ADR 0018 run on the replay set with the model currently served (Qwen4 at 127.0.0.1:11234, flags only). TDD: the failing test is committed first in every package.

### Wave 1: technical blockers and independent ready work. STARTABLE NOW; needs no owner choice. All four run in parallel in separate worktrees (disjoint files).

**WP-1 Runner structured output (W-52 prerequisite; Qwen4 note recs 2-3).** Size M.
- Goal: make the missing-brace failure diagnosable and test `json_schema` as an opt-in arm.
- Files: `runner/opencode.ts` (`extractJson` :67, body build :144-147, final-reply path :281), `runner/agent-runner.ts`, tests `test/runner-*.test.ts` (new `test/runner-structured.test.ts`), fake OpenCode server fixture already in test dir.
- Tests first: (a) a reply with one missing `}` yields an error naming "unclosed 1"; (b) run record carries `finishReason`, `tokens.{input,output,reasoning}`, reply tail 200 chars; (c) with option `structuredOutput:'json-schema'` the request body contains `response_format:{type:'json_schema',json_schema:{name,schema}}` for a task with `tools.allow` empty, and does not for a task with tools; (d) Ajv still rejects a schema-invalid constrained reply.
- Option plumbing only: a `structuredOutput?: 'prompt-only'|'json-schema'` runner option; no config wiring (WP-3 does that).
- Tests: ADR 0033 d4 / Qwen4 note hypotheses 1-3. Falsification: if the diagnostics show the failing replies end with `finish_reason: length`, hypothesis 3 (output cap) not the grammar is the cause: amend ADR 0033 d4 to put the output-cap check ahead of the A/B and drop the "grammar" rationale from its Context.
- Measure: none to merge. The A/B itself is WP-9.

**WP-2 Profile schema and provenance (ADR 0033 d1-d3).** Size M.
- Files: `config/defaults.ts` (schema + defaults near :42), `config/load.ts` (stray-id refusal like :49-51), `config/policy.ts` (validate effort word is a string; do not hard-code model words), `runner/provenance.ts` (add `profileDigest`, `sent` values; keep `provenanceOf` back-compatible: unknown fields absent), tests `test/config-*.test.ts`, `test/verdict-provenance.test.ts`.
- Tests first: profile for an id not in `modelPool` refused; unset keys send nothing; effective profile digest is stable across key order; provenance round-trips with and without profile (old verdicts still parse at `provenance.ts:23-24`); override by `--context-limit` is recorded as override.
- Does NOT wire into the runner (WP-3) and does NOT alter warden.yml.
- Tests: ADR 0033 d2 (profile change is a new configuration). Falsification: if the first Qwen4 replay shows effort `high` vs `low` produce results inside each other's paired 95% interval on the same cases, amend ADR 0033 d2/0022 amendment text to say effort is recorded but not part of the qualification identity.
- Measure: none.

**WP-4 Review checks batch 1: W-39 then W-34, W-35, W-38 (issues #99, #94, #95, #98).** Size M-L, one worker, serial inside (shared `review/rules.ts`, `review/slice.ts`, `merge/gates.ts`).
- W-39 citation resolution (cited rule must resolve; `review/rules.ts` `citedPath`), then W-34 test-provenance labels (`review/slice.ts`, `review/context.ts`, `merge/gates.ts`), W-35 older-test rule prompt+check, W-38 special-casing check and planning-doc check. W-36 (sprawl finding only; redundant test is card-only per S-3), W-37 follow in the same worker if time allows, else Wave 2.
- Tests first: per issue acceptance (issue bodies are the spec; the triage has per-issue notes). Each adds a rule-table entry with a check (ADR 0028 d2: no rule without check or `judgment`; `test/output-rules.test.ts` already audits).
- Tests: ADR 0017, ADR 0028 d1-d2. Falsification: if a new check fires on more than the replay set's known-clean cases at the scorecard limit (false-positive rate above ADR 0018 limits), mark it `judgment` in the table and amend ADR 0017's text for that rule.
- Measure: replay with Qwen4 before/after (shared with W-52 runs); W-40 later needs W-39 plus W-29.

**WP-D Docs, glossary and tracker closeout (W-3 #64, stale items, rows 5, 6, 13, 17-20).** Size M. Docs and GitHub label/comment writes only; no code.
- Files: `README.md` (ADR table: note 0031 unused, statuses), `docs/prd/0001-warden-of-the-gate.md` (TL;DR and §2 LM-Studio/local-only wording per W-3; line 8/710 alpha wording; [O] row), `docs/adr/0006-*.md` (`lms ps` line), `docs/adr/0028-*.md` (replace the stale limit table with a one-line pointer to the 2026-11-29 updates; status wording), `GLOSSARY.md`, `docs/backlog/BUILD-BACKLOG-2026-11-27.md` (last row: #171 merged), `docs/research/SUMMARY.md` index lines for new notes. GitHub: swap labels on the 14 mislabelled issues (triage section 3), tick #184 boxes 1-2 and name the two open pieces of 3, update #63 tables, rewrite #112 scope (Qwen4, drop Sushi/LM Studio), fix #70 label and #68 scope, close W-55 #115 by pointer to ADR 0029.
- Conflicts: the working tree holds uncommitted edits to README.md, MODEL-CONNECTIONS.md, SUMMARY.md and the files other agents own (QWEN4-INTERACTION-PROFILE.md, ADR 0033, BEADS note). WP-D starts only after those are committed or on a branch cut from them, and never edits those three owned files.
- Test: `npm run docs:check`-style link check if present, otherwise a grep that every relative link resolves (worker runs the repo's existing docs test).
- Tests: alpha rule itself. Falsification: n/a.

### Wave 2: after WP-2 merges (config files) and WP-1 merges (runner). Items in the same row run in parallel; each cell is a separate worktree.

| WP | Content | Needs | Files |
|---|---|---|---|
| WP-3 | Wire profile into runner and replay: effort sent (`chat-template-kwarg` or `reasoning_effort`), structured-output mode from profile, window from profile with flag override; replay manifest and `metrics/pilot.ts` print the configuration key | WP-1, WP-2 | `runner/opencode.ts`, `commands/run.ts`, `commands/replay.ts:64-75`, `replay/replay.ts`, `metrics/pilot.ts` |
| WP-5 | W-4 endpoint registry (#65): schema `runtime.endpoints`, registry entry per MC-1..9 (tier, API style, classification, grant), back-compat read, drop `runtime.provider=local` mandatory and `policy.ts:60` | WP-2 merged (shares config files) | `config/defaults.ts`, `config/load.ts`, `config/policy.ts`, `config/schema*`, tests |
| WP-8 | PR-card blast radius [F] | none | `factory/pr-body.ts`, `implement/slice.ts` (read `doorFor` output only), `discord/cards.ts`, tests |
| WP-10 | Tool-surface record [M] step 1: surface descriptor in provenance, fail-closed preflight on an unrecorded tool | WP-2 (provenance.ts) | `runner/provenance.ts`, `runner/preflight`, `triage/slice.ts:83`, `review/slice.ts`, `implement/slice.ts:50` |
| WP-11 | Partials verification: W-23, W-30, W-32, W-33 (check each against main, close what is met, build the small gaps listed in triage) | none | `review/*`, `implement/*`, `verify/*`, `metrics/*` |
| WP-12 | #184 part 3: citation-to-snapshot validation; Triage orientation block built by Warden without a model + replay flag (ladder arm B) | none | `triage/slice.ts`, `triage/rules`, `replay/replay.ts` flag |

Serial inside Wave 2: WP-3 after WP-1+WP-2; WP-5 after WP-2; WP-6 (below) after WP-5.

**WP-6 W-5, W-6, W-7 (#67, #68, #66).** After WP-5. Size M-L.
- W-5: remove `--lmstudio-url` alias sites (`commands/run.ts` 7 sites, `commands/replay.ts:64`) with a deprecation notice. W-6: per-style conformance preflight (minimal request, structured-output/tool-call, once per scan, recorded in run record; Chat Completions, Open Responses, Messages each their own check). W-7: external-endpoint policy per registry.
- Tests: MC-4/5/6 rulings; falsification for ADR 0033 question 1 (pool id vs endpoint+model pair): if two endpoints serve one model id with different structured-output behaviour in W-6 preflight, re-key the profile to endpoint+model in ADR 0033 and WP-3.

**WP-7 W-36, W-37 then W-40 after W-29 (#96, #97, #100).** After WP-4. W-40 per-model pause needs W-29's family field (W-4 dependency), so W-40 waits for WP-5.

**WP-13 W-43, W-47, W-48 (#103, #107, #108)** run parallel to WP-6 with no file overlap: `credentials/controller.ts`; `merge/gates.ts` `BranchRules` (rulesets introspection; after WP-4 finishes gates.ts edits); retro reading prior decisions (`retro/*`; overlaps ADR 0029/0032 research, keep read-only, no store). Plus the replay base-commit guard test (row 8) belongs here, a test only: any context builder takes the case's `base` and fails if the commit is a descendant of the fix.

### Wave 3: measurement track (W-52 #112). Serial, one operator agent, uses the single model server; not parallel (the model server is a shared resource).

**WP-9 Measurements** Size L, mostly wall time.
1. Baseline: current runner, Qwen4 flags, effort `default` (records what the server applied), full 64-case set. Report agreement, per-defect recall/precision, finish reasons, repair-round rate.
2. A/B `prompt-only` vs `json-schema` on retro first, then final reply of implement (ADR 0033 "A/B by replay"), then with MTP and PLD off.
3. Effort A/B (`high` vs `low`) paired 95% interval, only if step 1 shows a difference worth testing.
4. ADR 0028 ladder A vs B (WP-12 flag); O only on remaining misses. C is not built unless O shows context closes a miss class.
- Each step writes a report under `docs/research/` following `docs/replay-reference.md` and amends the ADR text whose falsification condition it hit. Qualification is not declared by a worker: the pilot gate is computed by `warden status`; a "qualified" outcome is reported to the owner, and moving `.github/warden.yml` is D1.
- Needs: the holdout cleanup (triage 5: both 2026-11-28 runs used the whole set, so the split has been seen) and D4 (OA-4/5 curated set) for a clean holdout.
- Tests: ADR 0033 d4, ADR 0028 ladder, ADR 0018. Falsification conditions are stated in each step: json-schema adopted only if valid-JSON rate rises and recall/precision do not fall outside the scorecard; otherwise drop the structuredOutput `json-schema` value from ADR 0033 and keep the diagnostics.

### Wave 4: owner-gated (do not start without the decision/action named)

- R-0 group W-12..W-19, W-21, W-49 completion, W-22: D2.
- W-62, W-63: D3.
- W-24, W-44, W-25 live part, W-50 live part: D5 (App write permissions, dispatch token).
- W-53/W-54: D4.
- W-51: npm scope (owner action OA-2, already tracked).
- WP-14 Retro candidate checks [J] step 1 and the dismissal reason set: D6.
- W-57, W-56, W-58, W-60: stay later.

### Parallelism and conflict map

| Wave | Parallel | Serial / conflicts |
|---|---|---|
| 1 | WP-1 (runner), WP-2 (config+provenance), WP-4 (review/*, merge/gates), WP-D (docs/GitHub) | none: disjoint file sets. WP-D waits for the other agents' uncommitted docs to land |
| 2 | WP-8, WP-10 (after WP-2), WP-11, WP-12, WP-13 | WP-3 after WP-1+2; WP-5 after WP-2 (config files); WP-6 after WP-5; WP-7 after WP-4 and (W-40) WP-5; `merge/gates.ts` shared by WP-4/WP-13 so WP-13's W-47 goes after WP-4 |
| 3 | none | one model server; runs are sequential |

## 4. Owner decisions (real choices only; no ADR acceptance)

Waves 1 and 2 need none of these. Ordered by what each unblocks.

| # | Decision | Options | Default |
|---|---|---|---|
| D1 | Switch `.github/warden.yml` pool to Qwen4 (`ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`, 127.0.0.1:11234)? Unblocks valid qualification evidence (W-52) | (a) now, (b) after WP-2/WP-3 land so the profile pins effort, (c) never | (b). Until then runs name the model by flag and the manifest records it |
| D2 | R-0: confirm the remaining [R] text of the PRD as requirements (clears 10 issues, seven already hold code) | (a) confirm all as written, (b) confirm with listed exceptions (for example W-14 closure caps 5/run, 10/day were agent-chosen), (c) leave proposed | (b): confirm, with the W-14 numbers marked unmeasured and kept configurable |
| D3 | A-23 / A-24 (ADR 0023 and 0024 details: config home, regression counting, starter promises; fix-difference and dependency/CVE class) | (a) rule now, (b) defer past MVP | (b); W-62/63 stay out of the restart |
| D4 | OA-4/OA-5: keep/drop review of `proof/p7/REVIEW.md` and sign the curated set (20 PRs, 20 issues). Unblocks a clean holdout, W-53, W-54 | (a) review now, (b) delegate a first-pass keep/drop proposal to an agent, the owner signs | (b) |
| D5 | External effects: grant the GitHub App contents/PR/check-run write on the pilot repo (OA-3) and a `workflow_dispatch` token for a real sweep (ADR 0026). Unblocks W-24, W-44, W-25, W-50 live evidence | (a) grant pilot-repo only now, (b) after Wave 2, (c) hold | (b) |
| D6 | Scope: should `/warden dismiss` take a closed reason set and Retro list candidate checks (ADR 0032 step 1) in this MVP? | (a) both, (b) candidate list only, (c) neither until after pilot | (c) |
| D7 | Scope: does the replay gate keep the §11 bar (90% agreement on blocking findings and triage) as the pilot gate, given REPLAY-AGREEMENT-CAUSES (diff-only ceiling about 71%)? Changing the formula is the owner's | (a) keep the bar and report per-defect recall beside it, (b) change the formula | (a) |
| D8 | W-30: keep `file-removal` as a default boundary class (not in ADR 0015's list) | (a) keep, (b) drop | (a) |

Removed per alpha rule (not owner decisions): accepting ADR 0033/0032/0030/0015 amendment/0028 ladder; the structured-output spike scope and the Qwen4 effort (both settled by WP-9 measurement); `--context-limit` figure (read from the server by WP-2/3); ADR 0031 (left unused).

## 5. Exit criteria for "MVP restarted" and tracking

True when Wave 1 is merged:
1. A Qwen4 smoke run of all four tasks (triage, review, implement, retro) produces either a valid result or a recorded diagnostic naming finish reason and token counts; the brace failure has a measured cause or a recorded "unknown, A/B pending" with the A/B command in the PR.
2. `warden.yml` accepts `runtime.profiles`; every run record and verdict carries the effective profile digest.
3. W-39 and at least W-34 or W-35 merged with rule-table checks; `output-rules` audit green.
4. Docs/tracker: 14 labels swapped, #184/#63/#112 current, W-3 closed, no doc says "merging is the owner's yes" for a Proposed ADR.
5. CI green (`npm test`, typecheck, workflow lint).

Tracking: GitHub label `ready`/`blocked`/`in-progress` per W-issue as the single status; #63 decision table and item map updated by each package's last step; each package's PR body lists "ADR passage tested / result / amended or held" (alpha rule); measurement reports in `docs/research/` linked from `docs/research/SUMMARY.md`; PR titles carry the W-number (triage 4 found they did not, which hid progress).

## 6. Worker briefs (hand over verbatim)

Common header for every brief: "Repo: warden-of-the-gate, work in your own git worktree cut from main. Test-first (commit the failing test first). Do not change the model, do not pull models, do not edit `.github/warden.yml`, do not touch docs/research/QWEN4-INTERACTION-PROFILE.md, docs/adr/0033-*.md or docs/research/BEADS-DOLT-GRAPH-FOR-WARDEN.md. A codegraph hook blocks plain Bash reads of `packages/warden/src`: use `codegraph node -f <file> --offset N --limit M`, `codegraph explore`, `codegraph query`. ADRs are Proposed working drafts (alpha); implement against them, and if your measurement or test contradicts a passage, amend it in your PR and say so in the PR body. No commits to main; open a PR titled with the W-number or WP id. Finish with a report: files changed, tests added, falsification result."

**Brief WP-1.** "Goal: make the Qwen4 missing-closing-brace failure diagnosable and add an opt-in json_schema request. In `packages/warden/src/runner/opencode.ts`: `extractJson` (line 67), model-entry `body` (lines 144-147), final-reply loop (line 281). Write failing tests first: (1) a reply missing one `}` returns an error that names the number of unclosed braces; (2) the run record includes finishReason, input/output/reasoning token counts and the last 200 characters of the reply; (3) with runner option `structuredOutput: 'json-schema'` and a task whose `tools.allow` is empty, the request body has `response_format: {type:'json_schema', json_schema:{name, schema: resultSchema}}`; with tools present it does not; (4) a constrained reply that fails Ajv is still rejected. Do not auto-repair JSON. Do not change defaults: `prompt-only` stays the default. Do not touch config files (another worker owns them). Done when `npm test` and typecheck pass and the PR body reports which of the four hypotheses in docs/research/QWEN4-INTERACTION-PROFILE.md (section 'Why the closing brace goes missing') the new diagnostics can already rule out using the fake server."

**Brief WP-2.** "Goal: add a per-model interaction profile, ADR docs/adr/0033-per-model-interaction-profile.md decisions 1-3. Files: `config/defaults.ts` (schema near line 42), `config/load.ts` (stray check near lines 49-51), `config/policy.ts`, `runner/provenance.ts`, tests `test/config-*.test.ts` and `test/verdict-provenance.test.ts`. Add `runtime.profiles` keyed by a `modelPool` id with keys reasoning {effort, sentVia}, structuredOutput {mode, target, tasks}, window {context, output}, notes; `runtime.sampling` stays and is read through the profile accessor (no duplicate storage). Failing tests first: id not in pool refused at load; unset keys send nothing; the profile digest is stable under key reordering; a provenance record without profile fields still parses (see provenance.ts lines 23-24); an overridden window is marked as override. Do not wire the profile into the runner and do not edit warden.yml. Done when tests pass and `warden config validate --show-effective` prints the profile."

**Brief WP-4.** "Goal: backlog W-39 (#99), then W-34 (#94), W-35 (#95), W-38 (#98), in that order, one PR each. Each issue body is the spec. Each rule gets a rule-table entry with a deterministic check or the word `judgment` (docs/adr/0028 decision 1-2; test/output-rules.test.ts audits). Files: `review/rules.ts`, `review/slice.ts`, `review/context.ts`, `merge/gates.ts`. Failing tests first, per issue acceptance. If a check cannot be made deterministic, mark `judgment` and say why. Done when each PR's tests and the audit pass and the PR body lists the replay case you would add."

**Brief WP-D.** "Goal: docs and tracker closeout, docs/backlog/MVP-RESTART-PLAN-2026-12-05.md rows 5, 6, 13, 17-20 and WP-D. Wait until the working-tree docs from other agents are committed. Edit only: README.md, PRD TL;DR/section 2 wording per issue #64, PRD lines 8 and 710, ADR 0006 `lms ps` line, ADR 0028 stale limit table and status wording, GLOSSARY.md, BUILD-BACKLOG last row, SUMMARY index. GitHub: swap labels on W-8..W-11, W-27..W-29, W-31, W-41, W-42, W-50, W-59..W-61 per docs in backlog-triage section 3, tick #184 boxes 1-2, update #63 tables, rewrite #112 scope, fix #70 label and #68 scope, close #115 pointing to ADR 0029. Write no code. Done when every relative link in edited docs resolves and each changed issue has a comment citing the main commit it was checked against."

**Brief WP-8.** "Goal: ADR 0015 amendment and PRD [F]: label a model-written blast radius as that session's claim and show Warden-derived boundary reach beside it. `factory/pr-body.ts` line 19 prints `blastRadius`; `triage/schema.ts` lines 8, 22 hold the Triage proposal's; `implement/slice.ts` `doorFor` (line 65) computes boundary classes. Tests first: rendered PR body and card mark the model text as a claim and include the derived reach; with no derived reach they print 'unavailable', never 'none'; neither changes the door or any gate. If `doorFor` hits are not printable without changing its return type, extend the return type minimally and say so (SUMMARY lists this as unverified). Done when tests pass."

**Brief WP-5 (Wave 2).** "Goal: W-4 (#65) endpoint registry per docs/research/MODEL-CONNECTIONS.md lines 153-166. Start only after the WP-2 PR is merged. Replace `provider:'local'` and bare pool ids with registry entries (tier, API style, classification, grant), keep a one-release read-compat for the old shape, remove `runtime.provider=local` from `MANDATORY` (`config/defaults.ts:69`) and the rule at `config/policy.ts:60`. Tests first from the issue acceptance. Do not add the conformance preflight (WP-6)."

Briefs for WP-3, WP-6, WP-7, WP-9-WP-13 follow the same pattern from the sections above; the coordinator expands each from its section when its dependencies merge.

## 7. Contradictions needing a ruling (summary)

1. ADR 0028 "merging is the owner's yes" vs PRD:710 "[O] remain open" vs code already built (rule table, limits removed 2026-11-29). Proposed ruling: Proposed working draft, implemented, under test.
2. ADR 0028 limit table (prompt 400/600/5) vs the 2026-11-29 update (no limits) vs `runner/opencode.ts:34` (no prompt cap): table is stale.
3. ADR 0033 question 1 (pool id vs endpoint+model) vs W-4 not built: key by pool id now, re-key with W-4 (falsification in WP-6).
4. ADR 0022 amendment says qualification covers effort and settings; no code stores them and `provenance.ts` records four fields. Closed by WP-2/WP-3.
5. `config/policy.ts:60` and `defaults.ts:69` (local-only mandatory) vs MC-1..9 rulings (remote tiers, grants): code is the stale side.
6. ADR 0013 Draft with a measured negative result vs W-55 "ready" and any text that still lists the pack as the baseline: W-55 superseded by ADR 0029.
7. ADR 0030 Context says the tool inventory is a past snapshot; PRD [M] (`PRD:440`) still reads as a future description: align after WP-10.
8. `.github/warden.yml:15` Inkling vs the served Qwen4; W-52 body cites Sushi and LM Studio.
9. ADR 0031 reserved by nothing; README should say unused.
