# Martin, "Unhobbling agent harnesses" (claude.dev, Anthropic, 2026-12-08)

**Domain:** How much structure an agent harness should put around a model: verification instructions, review steps, reasoning scaffolds, fixed processes, tool shape, sub-agents, budgets, time signals and prompt emphasis.
**Researched:** 2026-12-09, against `main` at `83fc021`, at the owner's request ("Research … review prd and then reevaluate all ADRs and incorporate the approaches"). Sources: the post itself, read in full; Anthropic's platform and Claude Code documentation, the Claude Code changelog and the public `claude-api` skill source it points to; the Anthropic engineering and research posts it summarizes; and the research literature on self-correction, budgets, tool shape and multi-agent systems, for the question the post does not ask (does any of it hold on a local open-weight model?). The longer research report, with every quote, is kept outside the repository in the project's research folder ("Unhobbling agent harnesses for Warden").
**Confidence:** HIGH that the mechanisms the post describes exist as described (each checked in Anthropic's own docs, changelog or skill source). LOW for its numbers: every benchmark delta is Anthropic's, on an internal 44-ticket toy benchmark with no published data. LOW as direct evidence for Warden: everything was measured on frontier Claude models, and the post itself says the right amount of structure "changes from model to model".

## What the post says

The post names nine harness anti-patterns in three groups and gives replacement guidance for each.

| Group | Anti-pattern | Post's replacement |
|---|---|---|
| Patching a gap the model no longer has | Verification rituals ("double-check your work") | Run checks on finished work against clear completion criteria; send specific failures back; limit retries |
| | Redundant review steps (a reviewer on every step or tool call) | One completion check on the finished work |
| | Reasoning scaffolds (think-out-loud tags, a "think" tool) | Built-in and interleaved thinking |
| Telling the model how to solve problems | Fixed process guidance and outdated rules | Give the goal, the reasons and completion criteria; prescribe steps only where order or completeness matters; for kept rules, say when they apply and why |
| | Narrow, overlapping tools | General tools with simple interfaces (shell, SQL); keep narrow tools that enforce a boundary or that testing shows are useful |
| | Mis-calibrated sub-agents (mandatory delegation, fixed roles) | Offer delegation, do not mandate it; divide work by the context each part needs |
| Hiding or distorting resource signals | Undersized token budgets | Budgets sized for the task; hard limits kept as backstops |
| | No sense of time (a hidden timeout) | Show the real time and token limits the model should plan around |
| | Boosters (IMPORTANT, MUST, CRITICAL) | The effort setting; "if work looks shallow, try higher effort before adding instructions" |

Two further recommendations: say whether to finish quickly or use the resources available, and "if Claude stops early, name the kinds of stops to avoid, but keep required approvals". For unattended runs, give the model a tool to report problems with its task or environment ("a missing file, a credential that doesn't work, or a tool that fails without an error"). It closes by telling readers to run evals before and after any change, on score and cost.

## The claims, and what each rests on

Labels: **verified** = the primary Anthropic source says it; **post-only** = only the post or another Anthropic blog post says it, with no data; **narrower** = the primary source says less than the post.

| Claim | Primary source | Result |
|---|---|---|
| Anthropic's docs recommend removing verification-ritual instructions. | [Prompting Claude Opus 5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5#task-scope-and-over-verification): "Claude Opus 5 verifies its own work without being told to. If your prompt contains explicit verification instructions … remove them." The general [prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) page still says to ask Claude to self-check, with Opus 5 as the exception, and says to treat a technique that names a model as measured on that model and test it before applying it elsewhere. The `claude-api` skill's `prompt-audit` rules remove rituals on Opus 5 and 5.5, keep them on Fable 5.1 and Mythos 5.1, and rewrite them into a specific check on Sonnet 5.5 and Haiku 5.5; checks against a written definition of done and safety reviewers are kept on every model. | **Verified, narrower.** It is advice for two named Claude models, not a general rule. |
| Instructions asking Opus 5.5 to write out its reasoning may get a request declined. | [Prompting Claude Opus 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5) names a `reasoning_extraction` refusal category: remove such instructions, set `display: "summarized"` and read the summarized thinking. A short explanation of the answer is still allowed. | **Verified.** |
| Thinking is always on for Opus 5.5 and off by default for Opus 4.8 and earlier; effort is the control. | [Effort](https://platform.claude.com/docs/en/build-with-claude/effort): five levels (`low` to `max`), default `medium` on Opus 5.5 and Haiku 5.5 and `high` elsewhere; on Opus 5.5 thinking "is always on and can't be turned off" (a request that disables it is refused). [Opus 5.5 migration guide](https://platform.claude.com/docs/en/models/opus-5-5/migration-guide): on Opus 4.8 and earlier, "requests without a `thinking` field run without thinking." | **Verified.** Not in the post, and the part that matters to Warden: a harness that never names an effort runs at a different effort when the model changes. |
| Interleaved thinking made dedicated think tools unnecessary in most cases. | [Extended thinking](https://platform.claude.com/docs/en/build-with-claude/extended-thinking); the [think-tool post](https://www.anthropic.com/engineering/claude-think-tool) now carries a note recommending extended thinking "in most cases". | **Verified.** |
| The game-maker evaluator moved from every build stage to one final check. | [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps) (2026-03-24). | **Verified, with a correction:** the source keeps an independent evaluator and calls separating worker and judge "a strong lever", worth its cost "when the task sits beyond what the current model does reliably solo". Fewer, later independent checks; not none. |
| Claude Code removed over 80% of its system prompt with no measurable loss. | Only an earlier claude.dev post (2026-07-24) by Anthropic staff, with no evals named. | **Post-only.** |
| A later Fermat's Last Theorem run, given git and a database instead of a coordination platform, finished faster on one-third of the output tokens. | Anthropic research post on the first formalization (2026-09-04: "dozens" of agents lost track, then Prove2Me); a claude.dev post (2026-11-09) on the 1,000-agent run, which used git and a shared Postgres database and calls itself a "toy experiment". | **Mostly verified.** |
| Support-desk deltas: verification ritual +23% cost; per-tool-call reviewer +89%; mandatory delegation +55%; booster +11%; a 6,000-token budget resolved 41% of late tickets against 100% at 40,000; the audits cut cost about 23% and lifted accuracy about 0.8 points. | The benchmark exists (Anthropic's [cost guide](https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence) describes 44 tickets, six prompts and deterministic grading as "reference 14"), but no data or code is published, and the cost guide reports a different audit figure (14% across two model upgrades). The post says the anti-patterns were planted by its authors and the result is "illustrative". At 44 tickets the accuracy gain is about one ticket. | **Post-only.** No number below is a Warden number. |
| `/goal` and Managed Agents dynamic workflows do final completion checks. | [Claude Code `/goal`](https://code.claude.com/docs/en/goal): after each turn a separate model checks a completion condition from the transcript only; it does not run commands or read files. Managed Agents workflow docs: a `completed` run "doesn't say whether the work passed". | **Verified.** Both are model-judged checks; neither is a deterministic gate. |
| `/claude-api prompt-audit`, `/doctor prompt-audit` and `/claude-api harness-audit` exist. | [Claude Code changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md) (2.1.221, 2.1.283, 2.1.335). | **Verified.** |
| Give unattended runs a tool to report problems. | The `claude-api` skill's `harness-audit` guide: proposed only for harnesses that run unattended and lack one; a single tool; the report names what is broken without secrets or file contents; reports go "somewhere a person already reads", duplicates grouped; the tool returns "the same fixed acknowledgment every time". Anthropic's [multi-agent research post](https://www.anthropic.com/engineering/multi-agent-research-system) says telling agents about tool failures "works surprisingly well" (anecdote). | **Verified that it is the guidance.** No study at any scale measures its effect. |
| Any of it applies to non-Claude models. | No Anthropic source says so. The `harness-audit` guide audits "only the Claude routes" of a harness that calls other providers. | **Not claimed.** |

## Does it hold on a local open-weight model?

Warden runs mainly on a local Qwen-class model through an OpenAI-compatible endpoint (mlx-serve today, the development server and not the only one) and may use frontier endpoints under a grant (PRD §9). The post's evidence is all frontier Claude. The literature on the points that matter:

- **Self-verification without an outside signal does not help small models, and can hurt.** [Huang et al., ICLR 2024](https://arxiv.org/html/2310.01798v2): after intrinsic self-correction "the accuracies of all models drop"; Llama-2-70b on GSM8K fell from 62.0 to 36.5. [Zhang et al., ACL 2024](https://arxiv.org/html/2404.17140v2): models of 13B and under self-correct well only "when paired with a strong GPT-4-based verifier". [Stechly et al.](https://arxiv.org/pdf/2402.08115) (GPT-4): a sound external verifier with retries gives most of the gain, and a bare pass or fail signal recovers most of what a detailed critique does. So the post's direction (drop "check your work" text, keep a check on the finished work) holds more strongly on a small model, provided the check is external and sound, not the same model grading itself. None of these studies used a 2026 reasoning-trained open model.
- **A per-step critic costs more for little gain** on frontier models (the post; a second-hand summary of Surge AI's harness benchmark, primary page not checked). No study compares a per-step critic with a final check on a 30B-or-smaller open model.
- **Undersized budgets backfire at small scale too.** [TALE, ACL Findings 2025](https://arxiv.org/html/2412.18547v5) (including Llama-3.1-8B and GPT-4o-mini): below a reasonable range a model ignores the budget and spends more (a 10-token budget produced 157 tokens). [BATS](https://arxiv.org/html/2511.17006v1): showing a tool-call budget improved accuracy and cut cost about 31% on Gemini 2.5 and Sonnet 4; no open model was tested. Anthropic's Opus 5.5 prompting guide shows an "elapsed / limit" line and tells harnesses to keep their own timeout, because the line shown is advisory.
- **General tools:** one open-weight data point (a 17.4B-active Flash-class model gained on Terminal-Bench with a Bash, Read, Write and Edit harness, a write-up at agenteconomics.org); Vercel's tool cut was on one frontier model and five queries; the [SWE-agent paper](https://arxiv.org/abs/2405.15793v3) found interface design matters. Warden's own [Schmid note](TALK-SCHMID-DELETED-90-PERCENT-OF-MY-HARNESS.md) already records his Flash-class demo showing no gain.
- **Boosters:** the evidence against them is frontier only (this post; OpenAI's [GPT-5 prompting guide](https://developers.openai.com/cookbook/examples/gpt-5/gpt-5_prompting_guide.md) on "Be THOROUGH" causing over-searching). No source found tested emphasis words on Qwen, Gemma or Nemotron, which makes this a replay question, not an assumption either way.
- **Thinking controls differ per model.** Qwen3 checkpoints take an on/off switch or come as separate Instruct and Thinking models ([Qwen quickstart](https://qwen.readthedocs.io/en/latest/_sources/getting_started/quickstart.md.txt)); Warden's own [Qwen4 note](QWEN4-INTERACTION-PROFILE.md) measured that mlx-serve takes effort words for Qwen4 and quietly turns an unknown word into `high`. Claude's `effort` has five levels. The word and the channel are per model, which ADR 0033 already records.
- **Multi-agent:** Cognition keeps writes single-threaded and found a fast sub-frontier model not good enough to lead; [Cemri et al.](https://arxiv.org/abs/2503.13657) list 14 multi-agent failure modes. The case against mandatory delegation is at least as strong for a small model.

## What Warden already does

Most of the post's direction is already in Warden, for Warden's own reasons:

- **Final checks are deterministic and external.** The trusted executor decides when Implement is done; "the session never decides it is finished" (ADR 0016); no model grading another model decides a gate (PRD §11); cited rules must resolve (ADR 0018).
- **No redundant review.** Review runs once per head and configuration and is never re-run on an unchanged head; the panel is opt-in and post-pilot (ADR 0021); completed triage is reused.
- **No prompt escalation.** "When a replay miss has a deterministic form, the fix is a check, not more prompt text" (ADR 0028, PRD §5 Review [O]). No prompt contains IMPORTANT, MUST or CRITICAL, and none asks for `<thinking>` tags or "think step by step".
- **Effort, not emphasis.** The loop monitor raises the effort word when it sees a real loop (`implement/loop-monitor.ts`), never adding prompt text.
- **Specific failures go back.** The verify loop feeds the executor's own failure output to the session (ADR 0016); the repair loop feeds back the check that failed (ADR 0028).
- **No mandatory delegation, no fixed roles.** Separate sessions exist where context must be separated (test and fix sessions, ADR 0014), not to mirror roles; the orchestrator and worker split is deferred and gated by replay (ADR 0007); skills are offered by name, not forced (ADR 0035).
- **No undersized budgets.** Owner ruling 2026-11-29: no unmeasured limit is a default.
- **Retest per model.** A new model or settings change requalifies on replay (ADR 0022); the interaction profile is per model (ADR 0033).
- **Measure before and after.** Replay with dev and holdout sets, repeated trials, 95% intervals and cost compared only on cases both configurations passed (PRD §11, ADR 0018, ADR 0027): stricter than the post's own advice.
- **A narrow "report a problem" exit already exists in one place:** `test-dispute` (ADR 0014), which the ImpossibleBench result it cites supports.

## Gaps the post exposes (checked in code on `83fc021`)

1. **The model never sees its limits.** `outputContract` (`runner/agent-runner.ts`) states the tools and the schema, never a budget, elapsed time, the verify-loop turn or the context window; when a budget is set, `BudgetMonitor` ends the session without warning, and the window guard speaks only at the moment of the cut (`runner/opencode.ts`). The post's "show Claude the real limits" and Anthropic's elapsed/limit line are absent.
2. **One silent cut.** `implement/slice.ts` passes a takeover's abandoned patches as `ab.patches.slice(0, 20_000)`, with nothing telling the session the text was cut. It is also an unmeasured limit under the 2026-11-29 ruling. The ADR 0013 context pack shows the right pattern: its cut is stated in the pack.
3. **No general way for an unattended session to say its environment is broken.** The review and triage result schemas have no field for a missing file, a tool that fails silently or an unreadable checkout; `test-dispute` covers one case on one task. PRD §9 already separates an inference outage from an item failure on the orchestrator's side.
4. **Prompt text that a control already enforces is written in capitals.** No IMPORTANT, MUST or CRITICAL, but one-word capitals on rules a deterministic control holds anyway, for example "Change test files ONLY" and "FROZEN" (`implement/slice.ts`, held by OS denyWrite and the digest check), "You may NOT close or reject anything" (`triage/rules.ts`, held by the tool surface and the writer), and similar lines in `implement/rework.ts`, `retro/slice.ts` and `review/prompt.ts`. Some capitals mark facts that replay misses taught (for example "AT THE PULL REQUEST HEAD" and "NEW-file line number" in `review/prompt.ts` and `review/rules.ts`), which are a different case.
5. **Method scaffolds in four prompts.** `triage/slice.ts` ("Diagnostic method: identify expected behavior, actual behavior …"), the review `method` rule in `review/rules.ts` ("first identify the intended behavior … Read every changed line, then trace …"), the bug path in `implement/slice.ts` ("Debugging method: restate the expected behavior …") and `implement/rework.ts` ("Treat each finding as a claim to investigate …"). On frontier Claude these are the post's fixed process guidance. On a 3B-active local model the literature does not say whether they help or hurt; they are judgment rules under ADR 0028 and are judged by replay.
6. **Stale text about limits that the owner removed.** ADR 0016 says `verification.loopTurns` defaults to 3; the code uses `c.loopTurns ?? Infinity` (`implement/slice.ts`), and the type's own comment still says "(default 3)". PRD §5 Implement, ADR 0014 and ADR 0016 say the executor keeps a 4,000-character tail; the executor passes `maxOutputBytes` through and `runContained` defaults it to no cap (`runner/seatbelt.ts`, commit `de456a1`, "remove arbitrary limits"). ADR 0005 still says `warden.yml` owns "finite budgets".
7. **Code and PRD differ on two human escalation counts.** PRD §5 Claim ("After three substantive contributor fix rounds, escalate to the maintainer") and §5 Rework ("After three cycles, escalate only if findings remain unresolved") are rules, and the 2026-11-29 ruling says "Limits a rule above requires stay". The code leaves `clocks.contributorFixRounds` and `clocks.reworkCycles` undefined, and `config/snapshot.ts` turns both into no limit (`?? Infinity`), so neither escalation fires by default. **Decided 2026-12-09 (@trek-e):** "Keep them at three": the PRD stands, and the code defaults are to be set to three (follow-up 7 below).

## Where the post conflicts with recorded owner rulings

These are listed, not resolved: Warden's rulings stand until the owner changes them.

| Post | Owner ruling | Status |
|---|---|---|
| "Avoid resource limits that are too small for the task, but keep hard limits as backstops." "Send specific verification failures back to Claude, and limit retries." | 2026-11-29: "i want every limit removed that isn't measured we can't measure if we limit it already". 2026-12-05: review and triage attempts per item have no cap (`config/defaults.ts`, `SESSION_ATTEMPTS = Infinity`). 2026-12-07: "Remove it", on the one repair round, with the measured result that no whole triage attempt was rejected in 90 case-runs against 9 before. | **Agree** on no undersized limits (the 2026-12-07 measurement is the post's 41%-against-100% point on Warden's own model). **Differ** on backstops and retry limits before measurement. PRD §9 already requires measured finite values before live activation, so the difference is in what runs before the pilot. No limit is added by this note. |
| Prefer general tools such as a shell. | ADR 0030 and ADR 0034: tools are named allows classified by exact name; the shell arm is a replay candidate for Implement and Rework only. | **No conflict**: the post itself keeps narrow tools that enforce a boundary. |

Rulings that agree with the post and are not conflicts: a fresh session makes the same model a new reviewer (2026-11-28); the panel is opt-in (2026-11-28); "overbuilt is a bug" (2026-11-28, a named stop to avoid); "prompting and guardrails" are the fix, not the model (2026-11-28); a loop, not slowness, is what the monitor acts on (2026-12-05).

## What changes in Warden

| Finding | Where | Change |
|---|---|---|
| Limits the model cannot see; a silent cut; no problem-report outlet | New [ADR 0036](../adr/0036-sessions-see-their-limits-and-can-report-a-broken-environment.md); PRD §9 **[U]**, §11 | Every limit that applies to a session (configured or measured) is stated to it at the start and in each verify-loop turn; any cut to an input is stated where it is made; every task result can carry one optional environment-problem report, routed as an outage or decision, never as an item failure. Adds no limit. |
| Prompt text: emphasis on enforced rules, method scaffolds, written-out reasoning | [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) amendment; PRD §5 Review **[U]** | Prompt text carries the goal, the reason and the completion criteria; a rule a control enforces is stated plainly once, without emphasis; method scaffolds are judgment rules tested by a trimmed-prompt replay arm on the pool model, never removed on the post's word; no prompt asks a model to write out its reasoning (a short rationale per finding stays). |
| Effort, not instructions; defaults that differ per model | [ADR 0033](../adr/0033-per-model-interaction-profile.md) amendment; PRD §9 **[U]** | Always send the recorded effort, never a server or API default; "shallow work: raise effort before adding text" is the order of fixes; a model whose thinking cannot be turned off refuses an `off` profile at load; a per-task starting effort is a profile field set by replay. |
| Stale "default 3" and 4,000-character tail | [ADR 0014](../adr/0014-frozen-acceptance-tests.md), [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md), PRD §5 Implement, [ADR 0005](../adr/0005-releasable-and-configurable-per-repo.md) | Text corrected to the code and the 2026-11-29 ruling. |
| Budgets enforced but not shown | [ADR 0006](../adr/0006-agentrunner-adapter-seam.md) | Points to ADR 0036. |
| Skill text that mandates instead of offering | [ADR 0035](../adr/0035-skills-are-trusted-base-guidance-loaded-by-task.md) | A skill description says when the skill helps; "load it before …" is a mandate and is replayed against an offer. |
| Pace and effort as routed outputs | [ADR 0019](../adr/0019-decision-model-router.md) | The router may propose an effort and a pace for a task, measured like its other outputs. |
| Supporting evidence for existing decisions | [ADR 0007](../adr/0007-local-first-model-pool.md), [ADR 0021](../adr/0021-cross-family-review-panel.md), [ADR 0022](../adr/0022-new-model-starts-paused.md), [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md) | One evidence line each; no decision changes. |

## Every ADR, checked against the post

| ADR | Verdict | Why |
|---|---|---|
| 0001 Triage is a built-in | Keep | A trust boundary; the post keeps those. |
| 0002 Stale clocks | Keep | Human-facing clocks, not model budgets. |
| 0003 Attributable voice | Keep | Not touched. |
| 0004 Open harness on approved endpoints | Keep | Its P0 record ("wall-clock is the hard bound") is the post's hard-limit point, already measured. |
| 0005 One package, configurable per repo | Amend | "finite budgets" contradicts the 2026-11-29 ruling; now "budgets set from measurement". |
| 0006 AgentRunner seam | Amend | Enforced budgets are also stated to the session (ADR 0036). |
| 0007 Approved model endpoints | Keep, evidence added | The orchestrator and worker split is v1.x and gated by replay, never mandated; the post's mandatory-delegation result and Cognition's sub-frontier finding support keeping it deferred. |
| 0008 Tiered autonomy and gates | Keep | Required approvals; the post keeps them. |
| 0009 Factory and product boundary | Keep | A trust boundary. |
| 0010 YAML business rules (standing orders) | Keep | Its Execute-Verify-Report discipline (do the work, verify it independently, report completion or blockers) is the post's completion-check shape. |
| 0011 Credential controller | Keep | Deterministic, not model-facing. |
| 0012 Serialized writer | Keep | Deterministic, not model-facing. |
| 0013 Code lookup (prefetched context pack) | Keep | Measured, opt-in, and states its own cut: the pattern ADR 0036 asks for. |
| 0014 Frozen tests | Amend | Stale 4,000-character tail; `test-dispute` named as the precedent for ADR 0036. |
| 0015 Contract review is the human gate | Keep | Required approval. |
| 0016 Verification loop | Amend | Stale "default 3" and tail; each turn tells the session its turn number and any limit (ADR 0036). The open retry-limit question stays with the owner. |
| 0017 Pre-existing tests and differential checks | Keep | Deterministic evidence; its "no limits" stance follows the ruling. |
| 0018 Measured, not estimated | Keep | The post's "evals before and after" at a stricter standard. |
| 0019 Decision-model router | Amend | Effort and pace become routed outputs, measured like the rest. |
| 0020 Review attention classes | Keep | Maintainer gate. |
| 0021 Cross-family panel | Keep, evidence added | Opt-in, and review runs once per head; the post's per-tool-call reviewer result is one more reason it is not a default. |
| 0022 New model qualifies on replay | Keep, evidence added | The post's "goldilocks zone changes from model to model" is this ADR's rule; Anthropic's docs say the same for their own models. |
| 0023 Promise checks | Keep | Deterministic completion criteria. |
| 0024 Behavior effect at Triage | Keep | Explicit completion criteria, which the post asks for. |
| 0025 Several candidates | Keep | Opt-in, N set by the operator, chosen by evidence; adding an N ceiling would be a new unmeasured limit. |
| 0026 External dispatch | Keep | Scheduler mechanics. |
| 0027 Replay cases validated | Keep | Measurement hygiene. |
| 0028 Output rules written once | Amend | How prompt text is written (no emphasis on enforced rules, method scaffolds by replay, no written-out reasoning). |
| 0029 Graph lookup | Keep | Prefetch first because small models drive tools worse (CodexGraph): the per-model caution the post itself states. |
| 0030 Tool surface is configuration | Keep, evidence added | The shell arm is how the post's general-tools advice gets tested on the pool model. |
| 0031 | none | The number is unused. |
| 0032 Repeated comments become checks | Keep | Prose becomes checks: the opposite of booster accretion. |
| 0033 Per-model interaction profile | Amend | Effort is always sent, chosen by replay, and is the first lever before prompt text. |
| 0034 Every function gets its tools | Keep | Already says no unmeasured cap; ADR 0036 adds visibility, not limits. |
| 0035 Skills | Amend | A skill description offers, it does not mandate. |
| 0036 (new) | Proposed | Visible limits, stated cuts and an environment-problem report. |

## Not adopted

- **The post's numbers as targets or thresholds.** They are Anthropic's own, unpublished, on planted anti-patterns.
- **Deleting structure because a frontier model needed less.** Warden's pool model is a small local model; every trim is a replay arm (ADR 0018, ADR 0022), and a removal is adopted only when the trimmed arm is not worse on the same cases, as the [Schmid note](TALK-SCHMID-DELETED-90-PERCENT-OF-MY-HARNESS.md) already concluded for tools.
- **A model-judged completion check (`/goal`-style) as a gate.** Warden's gates stay deterministic; a model grading model output informs analysis only (PRD §11).
- **A stronger model as the verifier** (the literature's answer for small models). Out of scope here: the owner's rule is that prompting and guardrails are the fix (2026-11-28), and frontier use is governed by the existing grants.
- **The audit commands as a dependency.** They are Claude Code tools for Claude routes; the guidance they encode is applied here by hand and tested by replay.

## Code follow-ups (not in this change)

These are recorded for issues; nothing in this documentation change alters code or behavior.

1. Remove or state the 20,000-character takeover cut (`implement/slice.ts`); under the 2026-11-29 ruling, removing it is the default. Done in #309: removed.
2. State limits in `outputContract` and in each verify-loop feedback turn (ADR 0036, part 1). Done in #309.
3. Add the optional `environmentProblem` result field and its routing (ADR 0036, part 2). Done in #309, including counting a `tool-failure` or `environment` report with an outage when the loopback forwarder could not pass a request on.
4. Correct the "(default 3)" comment on `loopTurns` in `implement/slice.ts`. Done in #310.
5. A trimmed-prompt replay arm on the pool model: the capitals on enforced rules, and each method scaffold, one at a time (ADR 0028 amendment).
6. Check on the live server whether OpenCode's own `max_completion_tokens` is fully overridden by the `null` the adapter sends (`runner/opencode.ts`); a hidden output cap would be the post's undersized budget and hidden limit at once. Done in #309 (2026-12-09, one request on mlx-serve, `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit`): the request OpenCode sends carries `max_completion_tokens: null` and no `max_tokens`. Whether the server applies a default cap of its own to a null was not checked.
7. Set the `clocks.contributorFixRounds` and `clocks.reworkCycles` defaults to three (`config/defaults.ts`), per the owner's 2026-12-09 ruling, so the PRD §5 escalations fire. Done in #310.
