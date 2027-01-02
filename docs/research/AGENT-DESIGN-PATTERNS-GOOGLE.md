# Google's agent design patterns against Warden: who coordinates, what ends a loop, and when another agent pays

**Domain:** which agent design pattern each Warden task uses, what the published guidance and the measured evidence say about those patterns, and what Warden could take from them.
**Researched:** 2026-12-27, against `main` at `a7e8bb8`, at the owner's request ("research https://docs.cloud.google.com/architecture/choose-design-pattern-agentic-ai-system and update prd/adr for both atlas and warden based on information learned").
**Main source:** Google Cloud, [Choose a design pattern for your agentic AI system](https://docs.cloud.google.com/architecture/choose-design-pattern-agentic-ai-system), last reviewed 2026-11-13. Other sources are listed at the end.
**Confidence:** HIGH that the guide says what is recorded here. LOW as evidence about Warden: the guide gives no numbers and cites no measurements, and almost none of the papers below test a model of the pool's size on whole repositories. Nothing was run.

## What the guide says, and what Warden does today

| Pattern | Google's advice | Warden |
|---|---|---|
| Single agent | Start here. Quality "can degrade as the number of tools and task complexity increase" | Every task is one session with its own tool list (ADR 0034, ADR 0030) |
| Sequential | For steps whose order does not change; cheaper than letting a model orchestrate | The spine: intake, triage, implement, review, merge, moved on by code |
| Parallel | For independent subtasks; the gather step "requires complex logic to synthesize potentially conflicting results" | Only as opt-in fix candidates (ADR 0025) and the opt-in review panel (ADR 0021). Code gathers, not a model |
| Loop | Needs an exit condition; a wrong one gives an infinite loop | The verification loop (ADR 0016), rework cycles, contributor rounds |
| Review and critique | When output must be accurate or meet strict constraints | Implement, then a fresh Review session, with deterministic gates beside it (ADR 0008) |
| Iterative refinement | When one step is not enough; design the exit carefully | Rework |
| Coordinator (a model routes the work) | For structured processes that need adaptive routing; more model calls | Not used. ADR 0019's router only proposes |
| Hierarchical, swarm | For ambiguous, open-ended problems. Swarm is "the most complex and costly multi-agent pattern to implement" | Not used |
| ReAct | For dynamic tasks; "an error or a misleading result from a tool in one observation step can propagate" | How every session works inside |
| Human in the loop | At a predefined checkpoint for critical or subjective decisions | Decision cards, approvals bound to a revision, standing orders (ADR 0008, ADR 0015) |

Microsoft's guide agrees on the simplest design that works, asks for an iteration cap **and** a defined fallback when it is reached, and says to route deterministically when the right agent is known from the input. No vendor read gives a recommended number of review rounds.

## What the measurements add

1. **Another agent rarely pays on repository code.** With both sides tuned, multi-agent systems scored 1.2 to 3.0 points *below* one agent on all 300 SWE-bench Lite tasks, for all four models tested. Only one of the four intervals excludes zero, so the finding is "no gain", not "harm". The one open-weight model, Qwen3-235B, is among them ([arXiv 2612.28759](https://arxiv.org/abs/2612.28759), preprint). *Added 2026-12-29:* across its other tasks the same paper finds that extra agents help only on the older or weaker models, Qwen3-235B among them, mostly in open-ended search. Warden runs a small open model, so this matters for it.
2. **The "17 times more errors" figure is easy to misuse.** It counts errors in the execution trace of independent agents, estimated from tokens. The same paper puts the difference in task errors at about 1.1 to 1.3 times ([arXiv 2512.08296](https://arxiv.org/abs/2512.08296), preprint).
3. **Two reviews find more than one, whoever does them.** One fresh same-model review and one other-model review did not differ significantly. One of each found 56.7% of planted errors against 42.7% for two same-model reviews, but no significantly more than two reviews by the stronger outside model ([arXiv 2610.01471](https://arxiv.org/abs/2610.01471), preprint).
4. **A fresh start can beat another try.** With the same six attempts, clearing the conversation at the point where debugging stops paying raised Llama 3.1 8B from 72.6% to 82.3% on HumanEval. Two of nine models did slightly worse at the earlier restart point; all nine did better at the later one ([arXiv 2506.18403](https://arxiv.org/abs/2506.18403), preprint, small functions and not repositories).
5. **Repeating a call is common in small models, and telling the model does not help.** Qwen3-8B repeated a call with the same arguments and the same result in 29.0% of runs, and in 57.3% once its history was summarized. Blocking the repeat, asking for reflection, a reminder or ending the run left success at 21.7% to 25.3%, against 25.1% with none of them ([arXiv 2610.19376](https://arxiv.org/abs/2610.19376), preprint).
6. **A wrong answer that looks right does the most damage.** Agents recovered from 81% of temporary tool errors that said so and 28% of temporary ones that returned plausible wrong data. Qwen3.6-27B finished 44.5% of tasks with sound tools and 11.3% or 8.3% with plausible wrong output ([arXiv 2606.05806](https://arxiv.org/abs/2606.05806), preprint, not coding tasks).
7. **People approve almost everything they are asked about one step at a time.** Claude Code users approved 97% of permission prompts but turned down 39% of plans. Testers stopped 13.6% of planted dangerous commands, falling from about 17% to about 5% after 50 prompts ([Anthropic](https://claude.com/blog/auto-mode-default-in-claude-code), a vendor's data in support of a product default).

## What Warden takes

| # | Point | Where |
|---|---|---|
| 1 | Write down which pattern each task uses and what ends each loop | New [ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md); PRD §5 |
| 2 | An added agent is compared with one agent **given the same tokens**, not with one agent given fewer | ADR 0048; amendment to [ADR 0044](../adr/0044-every-part-must-beat-its-absence-on-replay.md) |
| 3 | The review panel's control is the same number of fresh same-model reviews | Amendment to [ADR 0021](../adr/0021-cross-family-review-panel.md) |
| 4 | When a fix loop repeats itself, a fresh session is tried as a replay arm beside raising the effort (*corrected 2027-01-01:* every fix turn already is a fresh session, so only a restart from the base is left to test) | Amendment to [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md) |
| 5 | Count repeated tool calls inside a session, which nothing records today | ADR 0048 |
| 6 | Plant plausible wrong lookup results in replay | Amendment to [ADR 0036](../adr/0036-sessions-see-their-limits-and-can-report-a-broken-environment.md) |
| 7 | Always saying yes is not, by itself, a reason to hand a decision to the judge | Amendment to [ADR 0041](../adr/0041-the-judge-takes-delegated-decisions.md) |

## Not taken

- **Fixed caps.** Google and Microsoft both recommend one. The owner's ruling of 2026-11-29 removes every limit nobody has measured, and no source gives a measured number for this kind of work. ADR 0048 names each loop's exit instead, and adds no limit.
- **A model as coordinator, a hierarchy or a swarm.** Warden's order of work is known in advance, which is the case both guides give to code. A swarm would also need a stopping rule of its own.
- **Google's agent gateway, identity and registry products.** They are cloud services. Their ideas (one identity per actor, deny by default, an inventory of approved tools) are already in ADRs 0011, 0030 and 0040.

## Other sources

- Microsoft, [AI agent orchestration patterns](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/ai-agent-design-patterns).
- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) (December 2024).
- One preprint disagrees with point 1: teams of coding agents beat a lone agent at higher cost, with most of the gain from planning ([arXiv 2610.17471](https://arxiv.org/abs/2610.17471)). Its figures were not re-checked for this note.

The papers were read in part, mostly through a page reader and sometimes from stored copies. Every figure above was read twice, in separate passes.
