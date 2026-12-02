# Why two different models score almost the same on replay, and what to change

**Current follow-up (2026-12-01):** [Evidence-led debugging and dependency-aware
handoffs](AGENT-HARNESS-EVALUATION.md) records the later repository-enabled runs,
tool-contract trace and proposed controlled experiments. The recommendations
below describe the earlier snapshot, not current rerun instructions: no
unmeasured finding/effort cap is reinstated. Similar scores do not alone prove a
shared-input bottleneck, and the later broker alias did not establish identical
underlying models across trials.

**Status:** Research, 2026-11-28. Read against `main` at `30229c8`; the file and line references below are to that commit. Fixes 2, 3 and 4 are built in the same pull request as this note (see "Built" under each cause); the gate itself is unchanged.
**Question (Tom, 2026-11-28):** switching from Qwen3.8 Flash 2bpw to Inkling 2 Mini bf16 slowed replay from about 32 minutes to about 2 hours and did not improve it. What should change instead? His view: "Pretty sure model isn't the problem here. Prompting and guardrails is." And on context: "you can't look at a block and figure out what it's doing. we need a high speed graph lookup."

| Run | Blocking agreement | Triage agreement | Source |
| --- | --- | --- | --- |
| Qwen3.8 Flash 2bpw | 14 of 33 (42%) | 14 of 32 (44%) | [REPLAY-QUALIFICATION-2026-11-28.md](REPLAY-QUALIFICATION-2026-11-28.md) |
| Inkling 2 Mini bf16 | 16 of 36 (44%) | 19 of 32 (59%) | Tom's run output, 2026-11-28 |

## Short answer

1. **The data supports Tom.** A 2-bit model and a bf16 model land two points apart on review. When very different models tie, the shared inputs are the limit: what the reviewer is shown, how its answer is checked, and how it is scored. Every cause below sits in Warden or in the replay set, not in the model.
2. **The blocking number measures less than it seems.** Its denominator moves with how many findings the model makes (that is the whole 33 vs 36 difference), a finding on the right defect but a wrong line is counted twice against the model, and a correct finding that the set does not know about counts as a false positive. Qwen's run actually caught 7 of the 14 known defects (50%), with 14 of its 26 findings on a known defect.
3. **The reviewer is shown only the diff.** In both runs no repository context was given (`--lookup-clone` was not used). Most of the 14 known defects were found later by a fix PR, and seeing them needs code or docs outside the diff. The context pack that already exists (ADR 0013) has never been measured with a model. That is the cheapest next run, and it is one flag.
4. **Triage is capped by the set, not the model.** 12 of the 32 triage expectations are maintainer policy calls (6 `wontfix`, 6 `needs-info`) made from comments and labels that the set does not contain, and the triager has no repository access. Inkling's 59% may be close to the reachable ceiling with today's inputs.
5. **Graph lookup is the right long-term lever, built as a prefetched pack first.** The published studies agree that smaller models gain from precise, prefetched context and lose when they must drive a graph tool themselves. The proposed [ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md) sets the options (codegraph as is, extend codegraph, or build our own on gsd-atlas) and what replay must show, with the ADR 0013 pack as the baseline to beat.

## Ranked fixes

Ranked cheapest-and-largest first. "Expected effect" is a hypothesis to test on replay, not a measured result.

| # | Fix | Cost | Miss type it targets | Expected effect (hypothesis) |
| --- | --- | --- | --- | --- |
| 1 | Run replay with `--lookup-clone` (ADR 0013 pack) | One flag, plus a local clone | Misses that need code outside the diff | Recall up on the 4 cases whose defect region the pack covers; little change elsewhere |
| 2 | Score per known defect, report precision apart, show near-miss lines, judge unknown findings | Small code change in `replay.ts`; can re-score the two existing reports offline | Measurement artefacts (double-counted wrong lines, unknown-but-real findings) | The reported number tracks real catches; Qwen's true recall reads 50%, not 42% |
| 3 | Number every new-file line in the rendered patch | Small change in `review/prompt.ts` | Wrong-line findings (counted as both a false positive and a miss) | Fewer near misses; precision and recall both up a few points |
| 4 | Send the sampling settings the model card asks for | Config in `runner/opencode.ts` | Run-to-run noise, long thinking, repetition | Less variance; Inkling runtime down |
| 5 | Stop throwing away whole results: per-finding rejection and a second attempt | Small change in `review/slice.ts` and `replay.ts` | Defects lost because one finding cited an out-of-scope path or a format error | Recovers the rejected cases (9 in the Qwen run, est. 8 already rescued by PR 174) |
| 6 | Give Triage its inputs: issue comments and labels in the set, read-only repo snapshot, scope docs | Set rebuild plus ADR 0028 item 3 | Policy outcomes (`wontfix`, `needs-info`) the model cannot see | Triage up on those 12 cases; the rest unchanged |
| 7 | Aggregate several samples (about 5) | 5x runtime | Recall on hard cases; triage label noise | Recall up; diminishing past 5 (SWR-Bench) |
| 8 | Graph lookup for Triage, Review and Implement | New component, ADR 0029 | Cross-file and docs-to-code defects the pack cannot reach | Has to beat fix 1 on replay before it is used |
| 9 | ADR 0028 rule table | Already decided, not built | Format rejections and prompt/schema disagreements | Accepted rate up; ADR 0028 itself says it does not fix missed defects |

Not on the list: a bigger model. Both runs point away from it, and Tom ruled it out.

## Cause 1: the score itself

**Evidence.** `packages/warden/src/replay/replay.ts`:

- Line 103: `const den = findings + misses`. The denominator is the number of findings the model chose to make plus the known defects it missed. A model that says more gets a bigger denominator. That alone explains 33 vs 36; nothing is wrong with the set.
- Line 106: `num: findings - fps`. The numerator counts findings, not defects. Two findings on one known defect count twice.
- Line 64: a finding matches only on the same path and either the curated lines or the same changed hunk. A finding on the right defect in a neighbouring hunk is a false positive (line 67) and the defect is also a miss.
- Line 67: any finding outside `mustFind` and outside `verifiedReal` is a false positive. The set's `mustFind` is "what a later fix PR changed" (`proof/p7/REVIEW.md`). A real defect that nobody later fixed counts against the model.
- Severity is not used. A `nit` and a `blocker` count the same.

**What the Qwen run really did.** From its report: 26 findings, 12 false positives, 14 findings on a known defect, 7 of the 14 known defects caught. That is 50% defect recall and 54% finding precision. The same split for Inkling needs its report file (see "What I need from you").

**Sourced practice.**
- SWR-Bench scores reviews against 1,000 verified PRs as change-actions and reports precision, recall and F1 separately. Its best single-pass system reached F1 19.38% ([arXiv 2509.01494](https://arxiv.org/abs/2509.01494)).
- The Martian Code Review Bench matches each comment to human-verified "golden comments" with an LLM judge and reports precision and recall separately ([withmartian/code-review-benchmark](https://github.com/withmartian/code-review-benchmark/)). The best tools sit near 60 to 67% precision and 65% recall ([superdiffs table of Martian data](https://www.superdiffs.com/benchmark/noise)).
- One run moves about 5 points on that benchmark ([kaicontext](https://kaicontext.com/benchmarks/code-review/)), so a 2-point gap between our two runs is within noise.

**Fix.** Keep the PRD §11 gate, but compute it from defects: recall = known defects caught / known defects, precision = findings on a known or verified defect / findings, each with its denominator. Report near misses (right file, line outside the hunk) on their own. Send findings the set does not know about to an LLM-judge pass (as Martian does) and then to `verifiedReal`, not straight to false positives. Repeat a run before reading a 2 to 5 point change as real.

**Expected effect.** No model change, so no real improvement. It makes every later comparison readable. The two existing report files can be re-scored offline without a new run.

**Built (part).** Replay now reports, beside the gate, `defectRecall` (known defects found of known defects), `findingPrecision` (findings agreed of findings made) and `nearMisses` (false positives on a known defect's file but outside its lines and hunk), per case and in total, and prints them in one line under the verdict. The PRD §11 gate still uses blocking agreement as before: moving the gate to these numbers is a PRD change for the owner. The LLM-judge pass for unknown findings is not built.

**PRD note.** The §11 bar (90% agreement) was set against today's formula. Changing the formula is an owner decision, not something to slip in.

## Cause 2: the reviewer sees only the diff

**Evidence.**
- Neither run used `--lookup-clone` ([REPLAY-QUALIFICATION-2026-11-28.md](REPLAY-QUALIFICATION-2026-11-28.md) line 13). The reviewer saw the patch text and nothing else.
- The 14 known defects come from later fix PRs (`proof/p7/REVIEW.md`), for example pr-3656: "a follow-up to #3656, fixing a defect in the guard that PR added." A later fix is, by its nature, something the original reviewers did not see in the diff either.
- 6 of the 14 defects are in `.md`, `.yml` or `package.json` files. No code graph resolves those today (Cause 8).
- The ADR 0013 pack was checked offline without a model (`proof/p7/results/lookup-check-2026-11-20.json`): it covers the defect region in 4 of 14 cases (pr-482, pr-4021, pr-5363, pr-366) and the later fix's other files in only 1 (pr-6074). So fix 1 has a known upper bound before it runs.
- ADR 0013 (`docs/adr/0013-code-lookup.md`) is still Draft: "Model effect not yet measured." The gap inventory says the same (`docs/backlog/GAP-INVENTORY-2026-11-27.md` line 188).

**Sourced practice.**
- PR-Agent adds 5 extra lines before and 1 after each hunk, and grows the window up to 10 lines until it reaches the enclosing function or class (`patch_extra_lines_before`, `allow_dynamic_context`, [configuration.toml](https://raw.githubusercontent.com/qodo-ai/pr-agent/main/pr_agent/settings/configuration.toml)).
- ByteDance's BitsAI-CR expands context to function boundaries with tree-sitter, up to four times the diff size ([arXiv 2501.15134](https://arxiv.org/html/2501.15134)).
- ContextCRBench found the PR and issue text help more than surrounding code: adding the PR description raised F1 by 72% on quality estimation ([arXiv 2511.07017](https://arxiv.org/abs/2511.07017)). Our review cases carry the PR title but not its description.
- CodeFuse-CR-Bench and AACR-Bench both found more context can hurt non-agent reviewers: Qwen3-235B scored 47.29 with the top-1 retrieved file and 33.55 with the top-5 ([arXiv 2509.14856](https://arxiv.org/html/2509.14856v3); [arXiv 2601.19494](https://arxiv.org/html/2601.19494)). Precision of context matters more than volume.

**Fix.** Run fix 1 now (command below). Then add the PR description to review cases at set build time, and grow each hunk to its enclosing function, as PR-Agent and BitsAI-CR do. Graph lookup (Cause 8) is the step after.

**Expected effect.** Recall up on the 4 cases the pack covers. If the pack moves nothing even there, that is itself the answer: prefetched symbol context is not what these defects need, and the graph must cover docs and tests.

## Cause 3: the model must count line numbers

**Evidence.** `packages/warden/src/review/prompt.ts` line 8 renders each file as `=== FILE i: path (status) ===` followed by the raw patch, with no line numbers. Line 14 tells the model that `"line" is the line number in the NEW file taken from the patch hunk headers`. The model has to count lines from the `@@` header. A miscount lands the finding outside the hunk, which the score treats as a false positive and a miss (Cause 1).

**Sourced practice.**
- PR-Agent turns each hunk into a `__new hunk__` block with the new-file number on every line and an `__old hunk__` block for removed lines (`decouple_and_convert_to_hunks_with_lines_numbers`, [git_patch_processing.py](https://raw.githubusercontent.com/qodo-ai/pr-agent/main/pr_agent/algo/git_patch_processing.py)).
- Sentry's own reviewer hit the same bug: comments land off by one because "The LLM must infer absolute line numbers by counting from the `newStart` value" ([getsentry/warden#256](https://github.com/getsentry/warden/issues/256)). Its proposed fix is per-line numbers.
- I found no controlled study that puts a number on the gain. This rests on practitioner reports.

**Fix.** Render patches in PR-Agent's numbered format. Keep `diffLines` and `sameHunk` as they are, so matching does not change.

**Built.** `numberPatch` in `review/findings.ts` prints the new-file number at the left of every added and unchanged line (removed lines get none), and the review prompt uses it. The `line-in-new-file` rule now says to copy that number. Matching is unchanged.

**Expected effect.** Fewer near misses. The size depends on how many Qwen and Inkling findings sat on the right file outside the hunk; the report files show it.

## Cause 4: the model runs without its sampling settings

**Evidence.**
- `packages/warden/src/runner/opencode.ts` line 110 writes only `name` and `limit` for the model. No temperature, top_p, top_k or presence penalty is sent, so mlx-serve uses the model's own defaults (temperature 1.0 in both models' generation configs, read earlier from Hugging Face).
- Line 185 appends "Think briefly, then reply" to every prompt, while the reasoning effort the server uses is not set by Warden.
- Every case is one sample; the score of a single run carries its full noise.

**Sourced practice.**
- The base model's card, [Qwen/Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next), recommends for thinking mode `temperature=1.0`, `top_p=0.95`, `top_k=20`, `min_p=0.0`, `presence_penalty=0.0`, `repetition_penalty=1.0`, and for non-thinking mode `temperature=0.7`, `top_p=0.80`, `top_k=20`, `min_p=0.0`, `presence_penalty=1.5`, `repetition_penalty=1.0`. It adds that "support for sampling parameters varies according to inference frameworks." Its `generation_config.json` holds temperature 1.0, top_k 20 and top_p 0.95, so for thinking mode the explicit values equal the defaults a server reads from the model; sending them makes the run the same whichever server and quantization serves it. (An earlier draft of this note quoted the older Qwen3-8B card, whose values differ; the Qwen3.8 Flash Next card is the one that applies.)
- PR-Agent runs at `temperature=0.2` ([configuration.toml](https://raw.githubusercontent.com/qodo-ai/pr-agent/main/pr_agent/settings/configuration.toml)).
- For classification and judging, low temperature gives consistent verdicts and high temperature lowers consistency ([arXiv 2603.28304](https://arxiv.org/abs/2603.28304)).
- OpenCode drops an agent's temperature for a self-declared model unless the model entry also sets `"temperature": true` ([anomalyco/opencode#42775](https://github.com/anomalyco/opencode/issues/42775)), and it has no `top_k` field at agent level. Model `options` are the route that works. I confirmed this in the code at commit `8b65fa2`, not at the current head.

**Fix.** Per model, send the card's settings with every request. Make "think briefly" a per-model setting rather than a fixed instruction. Check with one request that the server receives them.

**Built.** `runtime.sampling` in `warden.yml`, keyed by a `modelPool` id, takes `temperature`, `topP`, `topK`, `minP`, `presencePenalty` and `repetitionPenalty`. Warden writes them into the OpenCode model entry's `body` ("Additional JSON request body fields", [OpenCode providers docs](https://opencode.ai/docs/providers)) in the OpenAI field names, so they reach the server with each request without depending on OpenCode's own temperature handling. A model with no entry sends nothing. An entry for a model not in `modelPool` is refused at load. Whether a given server honours `top_k`, `min_p` and `repetition_penalty` is the server's choice, as the card says; one request in the server log confirms it. "Think briefly" is not changed yet.

**Expected effect.** Less run-to-run noise and shorter outputs. It may explain part of the Inkling runtime, which I cannot confirm without its report's per-case `wallMs`.

## Cause 5: one bad finding throws away the whole review

**Evidence.**
- `packages/warden/src/review/slice.ts` lines 133-134: a single finding that cites a path outside the PR fails the whole result. Duplicate ids and a verdict that does not match the findings also fail it whole.
- `packages/warden/src/replay/replay.ts` line 57: `maxAttempts: 1`. A failed case gets no second try, and every known defect in it becomes a miss.
- `packages/warden/src/review/prompt.ts` line 12 caps findings at 5.
- The Qwen run had 9 format rejections; PR 174's repair round is estimated to rescue 8 ([REPLAY-QUALIFICATION-2026-11-28.md](REPLAY-QUALIFICATION-2026-11-28.md)).

**Sourced practice.** BitsAI-CR keeps generation and filtering apart: a second pass decides per comment whether to keep it, which raised precision from 54.50% to 67.12% ([arXiv 2501.15134](https://arxiv.org/html/2501.15134)). Dropping one bad comment rather than the whole review is the same idea.

**Fix.** Drop the offending finding and keep the rest, recording the drop. Allow a second attempt in replay, as live review already can. Keep the cap at 5 until the per-defect score (Cause 1) shows whether it costs recall.

**Expected effect.** Recovers the rejected cases not already saved by PR 174.

## Cause 6: Triage cannot see what the maintainer saw

**Evidence.**
- `proof/p7/build-set.ts` line 19: a triage case holds only the title and the body, cut at 6,000 characters. No comments, labels or linked PRs.
- `packages/warden/src/triage/slice.ts` line 69: `tools: { allow: [] }`. The triager cannot look at the code or docs to tell "already fixed" or "out of scope".
- 12 of 32 expectations come from maintainer policy labels (`proof/p7/REVIEW.md`): `wontfix` → not-actionable on 646, 2696, 3340, 4027, 4884, 5494; `needs-info` → needs-info on 216, 381, 1650, 1697, 1989, 2167. The reason for those labels is usually in the comments or in project scope, which the model never sees.

**Sourced practice.** ContextCRBench: textual context (issue and PR descriptions) gave larger gains than code context ([arXiv 2511.07017](https://arxiv.org/abs/2511.07017)).

**Fix.** Rebuild the set with the issue's comments up to the moment of the maintainer's decision (never after, or the answer leaks), and its labels other than the one being predicted. Give Triage the read-only repo snapshot and the project's scope documents (ADR 0028 item 3). Then rerun triage alone.

**Expected effect.** Movement on those 12 cases only. If they still miss, the expectation may not be reachable from public text, and the set should mark them.

## Cause 7: runtime

Inkling took about 2 hours against Qwen's 32 minutes. The likely causes are bf16 weights against 2-bit, and long thinking at temperature 1.0 with no reasoning limit. I have not confirmed this: the per-case `wallMs` in the Inkling report would show whether a few cases ran long or every case did. It does not change the ranking.

## Cause 8: graph lookup

Tom's point is right: a reviewer that sees a block without its callers, tests and the docs that drive it is guessing. The question is how to give it that, and how fast.

### What exists

- **ADR 0013 context pack** (`src/lookup/`, `src/review/context.ts`): compiler-backed (TypeScript LanguageService), precise, inferred and text tiers, 16,000-character budget, inlined into the prompt; the model stays tool-less. TS/JS only. Covers the defect region in 4 of 14 replay cases. Never measured with a model.
- **PR 183 / Coyle talk note** (`docs/research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md` lines 35 and 93) set Graph RAG aside in favour of a rule table. Looking at it again: that call was right for guardrails, which is what the talk was about, and ADR 0028 itself says missed defects need context, not rules. It did not weigh a code graph for context. This note does.

### Incumbent: codegraph

Tom uses "codegraph" through an MCP server and a SessionStart "codegraph worktree indexer" hook (`docs/research/PITFALLS.md` line 45). Several projects share the name. **I assumed `colbymchenry/codegraph`** (v1.6.5, read at commit `aedff9a`, 2026-11-28); please confirm.

- MIT licence. Native Rust parsing kernel over tree-sitter grammars for 20 languages, stored in SQLite; CLI with JSON output, a library API and an MCP server.
- Speed (vendor-reported): the 27,000-file Swift compiler repo indexes fresh in about 100 seconds; a one-file save re-syncs in about 0.3 to 0.4 seconds.
- Matching is by name (tree-sitter), not by compiler. No Markdown, YAML or JSON support in its language list.
- Kept current by a file watcher, not bound to a commit. Replay needs the graph as of each PR's head, so this has to be handled.
- Telemetry is on by default and can be turned off (`codegraph telemetry off`). Warden would have to turn it off.
- Its own benchmark measures agents answering architecture questions with fewer tool calls, not review quality.

### Roll our own: gsd-atlas

Tom's description: "a codegraph + sdk reference library for the coding agents to check against." Read at `open-gsd/gsd-atlas` commit `7147e43` (current head).

- **Code graph half.** Alpha. TS/JS only (`.ts/.cts/.mts/.js/.cjs/.mjs/.jsx`, not `.tsx`). Grammar tier plus a TypeScript-compiler precise tier, stored in local SQLite (`node:sqlite`). CLI (`find`, `refs`, `context`, `impact`, `explain`, `history`) and seven MCP tools. Revision-bound `history --at`. No network, no telemetry. Node 24.16+, macOS and Linux.
- **SDK reference half.** Designed in `docs/SDK-PROVIDERS.md`: read the project's target level (tsconfig `lib`, `engines.node`, browserslist) and answer what APIs exist at that level from files installed with the toolchain (`lib.*.d.ts`, `@types/node`, MDN browser-compat-data). **Not built**: `docs/reference/alpha-limitations.md` says "No SDK pack exists, and no built-in module has a `platform` tier."
- **Evaluation.** "OVERALL: MVP not met". Accuracy 0.80 against a grep arm's 0.75 (met), but 61% more tokens (not met) and 72.7% verifiable citations against an 80% bar (not met). The model called an atlas tool in only 38% of sessions (`docs/eval/diagnosis.md`). The project gates further work on a new registered run.
- I could not see anything kept outside the public repo. Tom mentioned atlas work "on the opengsd database"; the coordinator's reading is that this is atlas's own local SQLite store.

### Comparison

| Approach | Precision | Covers MD/YAML/JSON? | Setup | Query speed | Revision-bound | Evidence of effect on review |
| --- | --- | --- | --- | --- | --- | --- |
| ADR 0013 pack (baseline) | Compiler-exact | No | Already built; needs a clone with heads | Not published | Yes (head commit) | None yet |
| SCIP + scip-typescript | Compiler-exact, defs, refs, implementations | No | npm install, one CLI run; we write the query layer | Index 1k to 5k lines/s ([Sourcegraph](https://sourcegraph.com/blog/announcing-scip-typescript)) | One index per run | None found |
| Tree-sitter map (Aider repo map) | By name | No | In-process | Not published | No (file mtime) | None found |
| codegraph (colbymchenry) | By name | No | One binary + SQLite | Vendor: sub-second re-sync | No (watcher) | None on review |
| CodeGraphContext | Tree-sitter, SCIP optional | No | Python + graph DB | Not published | Not described | None |
| Joern code property graph | AST + data flow | No | JDK 19, docs show 30 GB heap ([Joern](https://docs.joern.io/installation/)) | Heavy | Snapshot | Built for security, not review |
| gsd-atlas | Grammar + TS compiler | No (links code comments to ADR file names only) | Node 24.16 + SQLite | Not published | Yes (`history --at`) | Accuracy +4.9 points, tokens +61%, MVP not met |

Name-only matching has a measured cost: one tree-sitter graph resolves 37% of TypeScript edges by itself and 81% with a language server on a 230-file service ([cartog](https://github.com/jrollin/cartog/), vendor-reported). Dedicated SQLite graph stores answer in under a millisecond to about 10 ms (codebase-memory, cartog, codescope; all vendor-reported), so speed is not the constraint once edges are resolved at index time.

### What the research says about how to use a graph

- **Small models do worse when they must query the graph.** CodexGraph on SWE-bench Lite: GPT-4o matched the AutoCodeRover baseline (22.96), but Qwen2-72B fell from 9.34 to 1.95; the authors say weaker models "may struggle to formulate appropriate graph queries" ([arXiv 2408.03910](https://arxiv.org/html/2408.03910)).
- **Graph context helps, by a few points.** RepoGraph added about 2 to 2.7 points absolute on SWE-bench Lite across four systems, with more tokens ([arXiv 2410.14684](https://arxiv.org/pdf/2410.14684v2)).
- **Review is not issue-solving.** On a 144-PR review study, neither static concatenation nor agent repository access beat the plain condition, and repository-aware strategies added latency ([Beyond More Context](https://sol.sbc.org.br/index.php/ise/article/view/46362)). AACR-Bench found agents improve with repository context but get worse on diff-local issues ([arXiv 2601.19494](https://arxiv.org/html/2601.19494)).
- **Agents do not reliably use offered tools.** gsd-atlas's own evaluation: tools used in 38% of sessions.
- **Anthropic's guidance** is a hybrid: retrieve some data up front for speed, and keep context to "the smallest possible set of high-signal tokens" ([Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)).

My reading of these, an inference rather than a cited finding: for a local model, build the graph lookup as a small, precise, prefetched pack chosen by the diff, with any model-driven tool optional and measured separately. That is the shape of the ADR 0013 pack, so the graph should replace its index, not its delivery.

### Gap no tool fills

None of the tools above follows references from Markdown, YAML or JSON into code: a workflow `.md` that calls a CLI command, a `package.json` script that names a file, a YAML step that runs a script. 6 of the 14 replay defects sit in those files. gsd-core is a workflow toolkit where much of the behaviour is in Markdown, so this has to be built whichever option is chosen. The ADR 0013 pack's exact-token text tier is the closest thing today.

## The next replay

Test fix 1 alone, on the same Inkling setup, so the only change is the context pack. One-time setup of a gsd-core clone with every PR head (references only), then the run. Replace the path on the first line with your set file.

```zsh
SET_FILE=~/path/to/gsd-core-maintainer-set.json
git clone https://github.com/open-gsd/gsd-core.git ~/projects/gsd-core-lookup
git -C ~/projects/gsd-core-lookup fetch origin '+refs/pull/*/head:refs/remotes/origin/pr/*'
cd ~/projects/warden-run
node packages/warden/dist/cli.js replay --runner opencode --set "$SET_FILE" --context-limit 573440 --trusted-ref replay-inkling --lookup-clone ~/projects/gsd-core-lookup
```

Use the same `--model-url` and other flags as your last Inkling run if you passed any. The full set (not `--split`) is used so the result compares directly with the two runs above; both earlier runs already used the full set, so no case is still unseen.

**Reading the result.** Look first at the 4 cases the pack covers (pr-482, pr-4021, pr-5363, pr-366). If they move, the pack works and the graph should extend its reach. If they do not, prefetched symbols are not what these defects need, and the graph work should start with docs and tests.

## Measured: the context pack (2026-11-28, evening)

Two runs on the same model and settings, one day after the note above: `Qwen3.8-Flash-Next-MLX-Serve-iQ-MLX-4.7bpw` through mlx-serve, OpenCode 2.4.1, `main` at `0fff3e3` (numbered patch lines, sampling from config), temperature 1.0, top_p 0.95, top_k 20, context limit 262,144. Only the context pack differs.

| Run | Context pack | Known defects found | Findings agreed | Review cases accepted |
| --- | --- | --- | --- | --- |
| A: full set, 64 cases | on (`--lookup-clone`) | 2 of 14 | 4 of 10 | 28 of 32 |
| B: the 32 review cases only | off | 6 of 14 | 9 of 16 | 27 of 32 |
| 2bpw baseline (for reference, different model, no numbered lines) | off | 7 of 14 | 14 of 26 | 30 of 32 |

Per case (from the two report files Tom sent):

- Found without the pack, missed with it: pr-2031 (rejected with the pack: reply not JSON), pr-3656, pr-4228, pr-366.
- Found in both runs: pr-85, pr-4230.
- Found in neither: pr-482, pr-5685, pr-4021, pr-5363, pr-6074, pr-3091.
- Rejected without the pack, missed with it: pr-585 (turn budget), pr-1499 (reply not JSON).
- With the pack, 12 of the 14 defect PRs were accepted with "no findings". No finding in either run sat on a defect's file outside its hunk (near misses 0), so matching and the numbered lines are not the cause.

**Reading.** With this pack, the reviewer goes quiet: it found a third as many defects. Of the 4 cases the pack was built to help (pr-482, pr-4021, pr-5363, pr-366), none moved, and pr-366 went from found to missed. Per "Reading the result" above, prefetched symbols are not what these defects need. One run of each is not a repeat, but a four-defect drop on the same cases is well outside the 2 to 5 point noise Cause 1 warns about. Why the pack silences the reviewer is not shown by the reports. Two hypotheses, untested: the pack comes last, nearest the answer, so it pulls attention from the patch; and it shows the changed code again as plain repository code (line numbers like the patch), which can read as "existing, so fine".

**Consequence.** The ADR 0013 pack as built does not clear the ADR 0029 bar, so it stays off. Since 2026-11-29 it runs only with `--context-pack`; `--lookup-clone` alone now gives the whole changed files and the head checkout (see [The reviewer gets the whole picture](#the-reviewer-gets-the-whole-picture-2026-11-29)). Any graph option must now beat run B, not run A.

**Also seen.** 4 of 32 review cases in run B, and 2 in run A, were rejected for "model-turn budget 40 exceeded" in a session with no tools, each a different case. These rejections alone keep the accepted rate below the 90% bar. See [the turn-budget rejections](#the-turn-budget-rejections-2026-11-29) below.

## Why six defects stay silent (2026-11-29)

Run B, with the patch alone, found nothing on six defect PRs. I read each one in [open-gsd/gsd-core](https://github.com/open-gsd/gsd-core) at the PR's head, next to the defect its later fix names (the references are in [proof/p7/candidates/prs.json](../../proof/p7/candidates/prs.json)).

| Case | The defect | Can the patch show it? | What the reviewer would need |
|---|---|---|---|
| pr-4021 | The bold-label pattern in `src/state-document.cts` has no `^` anchor, so a bold label in the middle of prose is rewritten (fixed in #4453) | Yes. The plain-label pattern a few lines below is anchored (`^` with the `m` flag) and the bold one is not, both in the same hunk | Nothing more. It is a prompting and rules target |
| pr-5685 | The `WRAPPERS` table in `hooks/gsd-secret-read-guard.js` leaves out value-taking options of sudo(8) and doas(1), so the guard fails open (fixed in #5874) | The table is in the patch, but seeing the gap needs the man pages from memory | Knowledge of those man pages. Code from the repository does not supply it |
| pr-6074 | Adding `labeled`/`unlabeled` to the Tests trigger makes every label change cancel the run in progress (fixed in #6093) | No. The cause is `concurrency: cancel-in-progress: true` near the top of the same file, outside the changed hunk | The rest of the changed file |
| pr-3091 | The ratchet compares with `typeof x === 'number'`, but parsed frontmatter values are strings, so the ratchet never fires (fixed in #5669) | No. That the values are strings is decided by the frontmatter parser, in another file | The parser the changed code reads from, by lookup (ADR 0029) |
| pr-5363 | The ROADMAP display name keeps the `(INSERTED)` marker that `phase insert` writes into the heading (fixed in #6023, issue #5824) | No. The marker is written by another command | Where else the ROADMAP heading is written, by lookup (ADR 0029) |
| pr-482 | Removing the outer `afterEach` retry let Windows `EBUSY` turn the next branch red (restored in #493) | No. The PR's comment says `cleanup()` retries internally, and `tests/helpers.cjs` at the PR head confirms it (`fs.rmSync` with `maxRetries: 20`, `retryDelay: 250`). The failure showed only later, on Windows runners | Nothing a code review can supply. The code reads as correct |

**Reading.** One of the six (pr-4021) is a target for the prompt and rule table. One (pr-5685) rests on what the model remembers about two man pages. Three (pr-6074, pr-3091, pr-5363) need code outside the diff, and of those only pr-6074 needs nothing more than the rest of the changed file. One (pr-482) cannot be found by reading code, which is the "subtly wrong expectation" [ADR 0027](../adr/0027-replay-cases-are-validated.md) leaves to the curator.

**Consequence.** On this set, review from the patch alone cannot reach the §11 bar. Four of the 14 defects cannot be seen in the diff, so at most 10 of 14 (71%) can be matched from it, and the gate's blocking agreement counts each miss in its denominator. That fits Tom's view that the model is not the problem, and it makes context the next lever after the rule table. It also means the next context test should be narrow. The ADR 0013 pack, which added lookup results after the patches, did worse than nothing (run A). The narrowest variant that would make one of these four visible is the rest of the changed file, for pr-6074. Any such variant is held to [ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md)'s bar: it must beat run B on the dev split.

## The turn-budget rejections (2026-11-29)

The rejected sessions ran 43 to 74 seconds for more than 40 assistant turns, so about one to two seconds a turn. That is too short for a review answer each turn, but the report recorded only "model-turn budget 40 exceeded", so it cannot say what the turns held. A session with no tools has no tool to call; whether the model tried one anyway is not visible.

The runner now adds what filled the turns to the rejection reason: how many turns there were, how many ended in text, how many held only reasoning or nothing, and the other parts by type, tool name and status (`turnShape` in `packages/warden/src/runner/opencode.ts`). Before, `runValidated` replaced the runner's reason with the bare budget line; now it keeps the runner's reason when it names the same budget. The next replay shows the cause in the report, with no debug run.

## The reviewer gets the whole picture (2026-11-29)

Tom, 2026-11-28: "the reviewer should always have the whole changed file". Nothing in PRD §5 Review limits the reviewer to the patch: it says to review against base context, gather symbol, reference and impact evidence, and assess the surrounding behavior. The patch-only packet came from the first review slice (2026-11-18), and the 60,000-character prompt cap was a number set in code, not a ruling. Both are replaced:

- **Every changed file whole.** Each changed file is in the prompt as it is at the head, every line numbered as before, the change marked `+` and `-` (`expandPatch` in `review/findings.ts`). A file goes in as its patch only when its head text cannot be read, does not match the patch, is removed, or the whole files together do not fit the model's window; the label says which, and with a checkout the file is still whole under `./repo`.
- **The repository at the head.** With `--lookup-clone`, `./repo` is the whole repository at the pull request head (the change applied), read-only tools only (read and list; glob and grep added the same day, see below). The older `--context-repo` snapshot stays at the base. The prompt no longer tells the model to read "sparingly".
- **The prompt is sized from the model's window:** (context limit minus output limit) at 3 characters a token, in place of the fixed 60,000.
- **Checked on the six silent PRs:** all 14 changed files expand to the whole head file with every patch line at its new-file number (`git diff -U3` against `git show`). The 6074 workflow file (1,097 lines) carries the `concurrency` setting the patch left out.

## Every limit in the review path, checked (2026-11-29)

An audit of every limit on what the reviewer sees or may say, against the PRD, Tom's rulings and the sources in this folder, found nine with no ruling or source behind them. Tom approved changing them ("yes", 2026-11-28). What changed:

1. **Nits are findings.** The `method` rule no longer says "do not comment on style, naming, formatting or taste"; those are findings at severity `nit` (ruling 1: nits block merge).
2. **Defects the change causes elsewhere count.** `real-defects` covers the changed lines and the code they affect (PRD §5 Review: "assess affected surrounding behavior").
3. **One off-diff finding no longer throws the review away.** A finding on another file the reviewer was shown is kept, shown in the review body, and counted off-diff in replay (ADR 0028). A finding on a file the reviewer was never shown is dropped alone and counted. This was Cause 5's whole-result rejection.
4. **No finding target.** The prompt states the hard limit of 50, not 5 (Cause 5: a low target may cost recall).
5. **Search.** With the head checkout the reviewer has glob and grep as well as read and list, all read-only (STACK.md's read-only set; Tom's /review-open-prs searches tests and docs for changed names).
6. **Budgets per task, from measured runs.** `runtime.budgets.perTask.review` and `.triage` override the shared budgets; none is set yet. Replay now records each session's turns, tool calls and wall time and reports median, 95th percentile and maximum per task, with how many sessions hit a budget (PRD budgets [R]: "from measured runs ... not one shared constant").
7. **Replay gets the live attempts.** A rejected replay case is retried up to the live number (3), as the next live run would be; each case records the sessions it used. The 3 is still the prototype's number, now settable from those counts.
8. **The patch limit comes from the window.** With no `maxPatchChars` configured, a pull request is sent back to be split when its numbered patches do not fit what this review's prompt leaves of the model's window.
9. **The prompt overhead is measured.** The 9,000-character estimate is gone: the room for files is the window minus this review's own prompt without the files and the output contract the runner appends (`outputContract` in `runner/agent-runner.ts`), and a whole file goes back to its patch exactly when the full prompt would pass the window.

Not changed: the posted-findings cap of 10 and the 600-character rationale and correction targets (Tom's call), and the PR description and linked issue, which the replay set does not carry yet.

## What I need from you

The two report files, so I can re-score both runs per defect without a new run:

- Qwen: `replay/report-2026-11-28T04-13-20-472Z.json` in the Warden home on your Mac
- Inkling: the newest `replay/report-*.json` from this afternoon

From them I would check: findings on a known defect's file but outside its hunk (Cause 3), findings per case, rejection reasons (Cause 5), the triage `got` labels on the 12 policy cases (Cause 6), and per-case `wallMs` (Cause 7). You do not need to review any rows.

## What I could not check

- The Inkling report, so its defect recall and precision are not split out here.
- The current head of OpenCode's sampling code (checked at commit `8b65fa2`).
- Which "codegraph" Tom uses, and anything about gsd-atlas outside its public repo.
- Where PR-Agent defines `diff_hunk_format`.
