# Talk Research: "Build a Coding Agent Harness From an Empty Loop" — Tejas Kumar, IBM

**Source:** AI Engineer Code Summit 2026 (San Francisco), Day 1, Tuesday 10 November 2026, 9:00 to 10:00 am, a one-hour workshop (https://aiewf.app/sessions/s0004; https://ai.engineer/code/2026/llms-full.txt). Posted on the AI Engineer YouTube channel on 2026-12-03, length 1:01:19 per the speaker's page.
- Video: https://www.youtube.com/watch?v=hUCn9ZnXujQ
- Transcript: [sources/kumar-coding-agent-harness-empty-loop-transcript.md](sources/kumar-coding-agent-harness-empty-loop-transcript.md). No caption times could be read, so this note cites its segment labels **[S1]** to **[S16]**, which follow the chapter list the speaker publishes.
- Speaker's own write-up of the same hour: https://tej.as/blog/how-to-build-a-coding-agent-harness (2026-11-04). Starting repo: https://github.com/TejasQ/basically-ai-harness (named on the session page; not opened here).

**Speaker:** Tejas Kumar, AI Engineer at IBM (AI R&D). IBM builds the Bob coding agent and trains the Granite models, so the Granite demo is also a product demo. He also runs a startup, Daiku (a cloud browser with saved logins), and sells an agentic-AI workshop, both named on his blog; the browser-tools and the "phases" numbers come from that product.
**Researched:** 2026-12-04.
**Confidence:** HIGH for what the talk says (full transcript read; one auto-caption copy). HIGH for the Anthropic price, caching, compaction and Managed Agents facts (read on the vendor's own docs). LOW for the headline "29% to 85%" claim: the speaker's own blog says it is a forecast from arithmetic, not a measurement (see claim 9). MEDIUM for relevance to Warden: it is an introductory build-along, not a study, and it reports no evaluation of a coding task.

> **Status: PROPOSED.** Nothing here changes code. No ADR or PRD change is proposed: the talk's useful parts are already decided in Warden (see "Against Warden"), and the rest conflicts with a standing owner decision.

---

## Why this talk matters to Warden now

It is the cleanest short statement of what a harness is: the model only generates language; the loop, the tool list, the caps and gates, and the context handling are the harness [S1, S4, S15]. Warden does not build that loop (ADR 0004 and 0006 put it behind the `AgentRunner` seam and use an open harness), so the talk matters for two narrower reasons. First, it is a checklist for what Warden must still measure and record about whichever harness it runs (budgets, context handling, tool surface). Second, it makes a numeric claim about long sessions failing that is tempting to cite and should not be, because its own source calls it a forecast.

---

## What the speaker claimed

1. Every harness reduces to three parts: tools, context primitives, guardrails. In March he listed six (model, tools, guardrails, verification, context, more); "today those six things are three" [S1, S2].
2. Without a harness a model forgets, runs away, and does not ask before destructive acts; a harness is the leash [S3].
3. Harnesses are domain specific: coding, computer use and finance each need their own tools and rules [S4]. A harness is a loop that contains the agent loop [S6].
4. A tool is a name, description, input schema and an execute function; the model only names the tool and arguments, the harness runs it [S6, S7, S13].
5. Two guardrails: a usage budget (his demo: 25 steps and 300k input plus output tokens per task) and a permission gate on a short list of dangerous tools; a refusal goes back to the model as a tool result so it asks the person [S8].
6. Context: cap tool results (a too-long result is cut with a note telling the agent to ask for less), mark the stable prefix for caching, and compact automatically at 90,000 input tokens because "if your prompt exceeds 100k tokens your pricing increases 5x when you use Haiku" [S9].
7. Caching cut the cost of a repeated 28k-token job "between two and 3X" in the live run; the printed figures in the caption are garbled [S10].
8. Subagents ("phases"): one long 120-step loop "succeeds about 25%" (later "29%") of the time; ten phases of twelve tasks, each in a clean context, reached 85%; "this is my own research" [S11].
9. The same harness ran offline on a small IBM Granite model through Ollama, and changing domains meant changing only the tools (browser tools), plus the gate [S12, S13].
10. Build versus buy: build the tool registry, the gates, the phases and the budgets; buy durable execution of the loop (Temporal, Inngest, Restate named) and, optionally, Anthropic's Claude Managed Agents [S14].
11. Takeaways: the harness, not a bigger model, delivers the outcome; know when to compact; yield to the user before irreversible steps; run evals before shipping a harness [S15].
12. Prediction: software factories, then a "super harness" that picks or builds other harnesses, "the path to AGI" [S16]. Opinion; not testable.

---

## Verification against primary sources

| # | Claim | Primary source | Verdict |
|---|---|---|---|
| 5 | 25 steps, 300k tokens, ask-first on write, edit and bash | Speaker's blog, step 3: `MAX_STEPS = 25`, `MAX_TOKENS = 300_000`, `ASK_FIRST` of write_file, edit_file, bash | Confirmed. These are demo constants with no stated basis |
| 6 | Haiku 5.5 price jumps 5x past 100k tokens | Anthropic pricing page: Haiku 5.5 input $0.10/MTok up to 100,000 tokens and $0.50 over; output $0.50 and $2.50; cache hit $0.01 and $0.05; a request's prompt length counts cache reads and writes | Confirmed, but it is specific to Haiku 5.5. The same page says other Claude 4.6-and-later models bill the full 1M window at one rate, so "compact before 100k" is not general |
| 6 | Compaction is a server-side Anthropic feature, set with a 90k trigger | Anthropic docs: strategy `compact_20260112`, beta header `compact-2026-01-12`, default trigger 150,000 input tokens, minimum 50,000; the docs now recommend compaction on demand (`compact-2026-09-04`) over threshold compaction, which stays in beta | Confirmed for the identifiers. The docs steer new work to a different mode than the demo uses |
| 6, 7 | `cache_control: {type: "ephemeral"}` caches the earlier turns | Anthropic prompt-caching docs: `ephemeral` is the only type; 5-minute write 1.25x, 1-hour write 2x, read 0.1x on Haiku 5.5 (0.05x on Sonnet 5.5 and Opus 5.5); 512-token minimum on Haiku 5.5 | Confirmed |
| 7 | "Between two and 3X" saving | Not reproducible: the caption's cached and uncached figures contradict each other, and the blog reports only a 3-call job at about a tenth of a cent | Unverified as stated |
| 8 | One long loop 29% versus phases 85%, "my own research" | Speaker's blog, step 5: "If each step works 99% of the time, a 122-step job run as one long loop finishes 0.99^122 of the time (about 29%)". The 85% is a forecast "for Daiku" for phases with one retry each, from 742 measured task lengths; the chart is captioned "my forecast for Daiku" | **Contradicted as a measurement.** The talk presents it as success rates observed; the written version says it is a calculation that assumes independent steps at 99% each. Per-step 99% and independence were not measured here or in the talk |
| 8 | Anthropic research says subagents are bad (and an X user) | None named; no paper or post cited | Unverified |
| 9 | Granite 4 tiny runs the harness offline through Ollama | Speaker's blog, step 6: `granite4:tiny-h` through an Anthropic-compatible endpoint, a different `baseURL`; caching and compaction are left out of the local request; the model answered a 3-file question correctly | Confirmed as a toy demo. It shows tool calling works, not that a small model completes coding tasks |
| 10 | Managed Agents is a hosted harness: loop, sandbox, caching, compaction | Anthropic docs: beta, header `managed-agents-2026-04-01`; objects are agent, environment, session, events; billed as tokens plus $0.08 per running session-hour; not eligible for zero data retention (except self-hosted) and not HIPAA-eligible; transcripts persist server-side until deleted | Confirmed. The talk omits the retention and data-residency limits |
| 1 | Six components in March, three now | AI Engineer Europe talk (March 2026), not opened | Unverified |
| 2 | IBM token spend "$2 billion a year" | No source | Unverified, offhand |
| 11 | A good harness gets "the same quality" from GPT-3.5 Turbo as from Opus | His March talk and a blog post, "Harnesses in AI" (not opened) | Unverified; his own claim, no benchmark seen |
| — | The workshop abstract promises "deterministic verification" (a failed check overrules the model) and "credentials the model never sees" | Session page versus transcript | **Not delivered in the recording.** Verification and secrets appear only in the abstract and, in one sentence, the blog's definition. The talk's loop ends when the model stops calling tools |

---

## Against Warden's code on main

| Talk point | Warden today | Reading |
|---|---|---|
| Harness is the loop plus tools, caps, gates, context | The loop is not Warden's; ADR 0006 puts it behind `AgentRunner`, and `packages/warden/src/runner/opencode.ts:17` notes the runner, not the harness, enforces tool-call and wall-clock budgets because the harness step cap bounds model steps only | Same decomposition. Warden's runner already learned that a step cap alone is not a budget |
| Fixed caps (25 steps, 300k tokens) | PRD section 10: the owner removed every limit that is not measured (2026-11-29); an unset budget is no cap, and replay reports turns, tool calls, wall time, largest input and output tokens per turn (PRD line 423). A hit budget ends as `budget-exceeded` (`runner/opencode.ts:262`, `runner/agent-runner.ts:16`; ADR 0018) | The talk's numbers are exactly the kind of unmeasured defaults the owner removed. Do not import them |
| Permission gate on dangerous tools, refusal returned to the model | Tool allow-lists per task (`IMPL_TOOLS` in `packages/warden/src/implement/slice.ts:50`), OS-enforced frozen paths (ADR 0014), no model-held credentials (ADR 0011), tool surface as configuration (ADR 0030) | Warden is stricter: the policy is enforced outside the model and does not rely on asking the person at run time |
| "The gate belongs to whoever owns the risk" (blog, step 7) | ADR 0008 tiered authority; merge gates are deterministic | Consistent |
| Context caps, caching, compaction | PRD line 435: compaction is one of the settings that make a new qualified configuration; Warden reviews run in fresh sessions and build a ranked context pack (ADR 0013, ADR 0029) | Compaction is already treated as a configuration change that requires requalification. Prompt caching is a per-token-cost concern; Warden's default tier has no per-token cost, so it matters only for a granted remote endpoint |
| Phases: fresh-context subagents with a short note back | Specialists run as separate fresh sessions, each with its own turn cap and structured output (ARCHITECTURE.md line 374); Implement uses separate test and fix sessions and a verify-and-continue loop of `loopTurns` (default 3) (`slice.ts:204-257`, ADR 0016) | Already how Warden works. The talk adds no new mechanism |
| Per-step reliability compounds over long jobs | Already noted in [the Coyle note](TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md) (claim 20: five steps at 99% give about 95%) | Same arithmetic; cross-link, do not duplicate |
| Swap the model by changing the endpoint | ADR 0007, ADR 0022 (new model starts paused), [MODEL-CONNECTIONS](MODEL-CONNECTIONS.md) | Warden also requires requalification on a model change; the talk's "swap freely" is the part not to take |
| Buy durable execution, not the loop | ADR 0012 (serialized writer), ADR 0026 (idempotent sweeps), ADR 0004 (local-first) | Warden's own state writer is its durability layer; no external workflow engine is proposed |

---

## What NOT to take

- **The 29% versus 85% numbers.** They are a forecast built on an assumed 99% per-step success and independent steps. Real errors in agent runs are correlated, so the 0.99^122 figure is not a base rate. If Warden wants evidence that long sessions fail more, [ADR 0018](../adr/0018-measured-not-estimated.md) already requires it to come from replay (tokens, turns and outcome per task), not from this arithmetic.
- **The 25-step and 300k-token caps and the 90k compaction trigger.** They are tuned to a cheap model's price cliff on a hosted API. The owner's rule is measured limits only; the 90k value also depends on one model's 100k pricing tier.
- **"Swap any model and it still works."** The talk shows a tiny model reading a file. Warden's ADR 0022 and the replay baseline exist because that is not enough to trust a model with review or merge verdicts.
- **Claude Managed Agents as a build-or-buy option for Warden.** It is a stateful server-side service, outside zero data retention, which conflicts with the local-first and no-credentials-in-sessions decisions (ADR 0004, ADR 0011). Noted, not recommended.
- **"Asking the person" as the main safety control.** The talk's gate is an interactive y/N prompt; Warden's controls are enforced outside the session.
- **The "super harness" and AGI predictions** [S16]. Opinion, with no evidence offered.

---

## Proposed changes

None.

- ADR/PRD: no change. The talk's decisions are all already covered (ADR 0004, 0006, 0008, 0011, 0014, 0016, 0018, 0022, 0030; PRD sections 9 and 10).
- One optional observation, for the owner rather than an edit: replay already reports turns, tool calls and tokens per task (PRD line 423). If the owner later wants the "long sessions fail more" question answered, the existing per-task measurements can be bucketed by turn count after the first pilot runs; no new field is required.

## Index lines

For `docs/research/SUMMARY.md` (a talk-note entry in the style of the Fraser one):

> Workshop on building a coding-agent harness from an empty loop (tools, caps and gates, caching and compaction, fresh-context phases, a model swap, build versus buy), read in full 2026-12-04. Full analysis, claim list and verification table: [TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md](TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md). Introductory build-along, no coding-task evaluation; its headline 29% to 85% phases figure is a forecast per the speaker's own blog, and the workshop abstract's verification and secrets layers are not in the recording. No ADR or PRD change.

For `README.md`:

> - [Kumar coding-agent-harness workshop](docs/research/TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md): IBM's Tejas Kumar building a harness from a bare loop; confirms Warden's runner, budget and fresh-session design, and flags that the talk's "29% to 85%" phases claim is a forecast and its fixed caps conflict with the owner's measured-limits rule. No decision changes.

## Validation 2026-12-04

The claim "no decision change" holds: every talk point maps to an existing ADR or PRD section (the caps and compaction rows to PRD section 10 and line 435, the tool surface to ADR 0030, the budgets to ADR 0018), and nothing in the ADRs or PRD cites a fixed cap or limit that this talk's numbers could contradict (the PRD removed every unmeasured limit on 2026-11-29; ADR 0028's 2026-11-29 update says the same). Corrections to this note's code references: the budget outcome is `budget-exceeded` (`runner/agent-runner.ts:16`, `runner/opencode.ts:262`), not `budget-exhausted`; `IMPL_TOOLS` is at `implement/slice.ts:50`, not `:177`. The `loopTurns` loop (`:203-257`), `runner/opencode.ts:17` and `config/defaults.ts` were checked and stand. Open for the owner, not an edit: ADR 0013 still says the pack is "clamped so patch plus pack fit the 60,000-character prompt limit" (Decision, Budget), while the PRD says no prompt-size limit has a default; whether that clamp survives in code was not checked.
