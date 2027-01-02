# Talk: Schroeder, "Why Domain-specific Agents Are the Future"

**Domain:** whether work is better split into many small, single-purpose agents than given to one general agent, and which model each of them should run on.
**Researched:** 2027-01-01, against `main` at `cf27c67`, at the owner's request ("Research https://youtu.be/wIPr9GmLRaQ from its transcript and see if can add anything to the adr and [prd] for warden").
**Confidence:** HIGH that the talk says what is recorded here (the whole transcript was read). LOW as evidence for Warden: the speaker's company sells this approach, and the talk shows no measurement of it. HIGH for what is said about Warden's code, which was read.

## Source

| Item | Fact |
|---|---|
| Video | https://www.youtube.com/watch?v=wIPr9GmLRaQ, Agentic AI Foundation, 24:38, published 2026-11-12 |
| Speaker | Justin Schroeder, Standard Agents |
| Transcript | Read whole through a page reader on the video's address. It carries no timestamps, so the times below are the chapters in the description. Not stored in the repository |
| Also read | The overview of his [Standard Agent Specification 0.1.0](https://standardagentspec-com.pages.dev/0.1.0/getting-started/overview) |
| Not seen | The slides, and the benchmarks he says "none of this is public information yet" |

## What the talk says

1. **One large model with skills and MCP servers is an old factory with one steam engine** (2:18). Each workstation should have its own motor: a small agent built around one or two tasks.
2. **An agent is ordinary software that uses a model's results** (3:33). The model is the part that is not predictable.
3. **Businesses want an agent for three reasons** (5:29): it fits their process, it can't do what it has no tool for, and it gets the same job right each time.
4. **A Gmail agent is safer than a Gmail skill** (10:24), because the agent "literally" has no other tools.
5. **A small job is easier to test** (15:00). Public benchmarks can't be trusted; a business should keep its own tests for its own process.
6. **Models are good at different things** (15:42), so each small agent can run on the model that does that job well and cheaply. His example is a model that is "bad at almost everything" and good at 3D scenes.
7. **An agent is built for one model** (22:01). Switching the model under it is "an anti-pattern", because nothing has been verified on the new one.
8. **Agents need standards** (18:53): installable like a package, and run on the same model, provider and quantization everywhere.
9. **Leave a working model alone until it is withdrawn** (23:16). "It does my business process right, let it sit."

Points 1 to 5, 7 and 9 are opinion. For point 6 he quotes one figure, a model "137 times cheaper than Fable per task", with no source or task named. It is not used here.

## What the measurements say

1. **Splitting a job into agents is not what pays.** When small multi-agent systems were rebuilt as one agent with skills, accuracy stayed about the same and tokens fell by 54% on average, on three small benchmarks ([arXiv 2601.04748](https://arxiv.org/abs/2601.04748)). The gain disappears when the list of skills grows long and similar. Together with the results already in the [Google note](AGENT-DESIGN-PATTERNS-GOOGLE.md), this speaks against point 1 as a rule.
2. **Which model is best does depend on the step.** In one study the model that came first at writing Python came last at repairing it: 95.1% against 94.5% and 93.3% for writing, 88.4% against 97.6% and 90.2% for repair ([arXiv 2510.01379](https://arxiv.org/abs/2510.01379), 164 small problems, so the gaps in writing are one to three problems). In another, the best model for each role differed from the best single model on four of five benchmarks, and swapping the same two models between roles turned a gain into a loss ([arXiv 2606.20629](https://arxiv.org/abs/2606.20629), preprint). This supports point 6.
3. **A prompt tuned on one model is not the best prompt for another.** The best prompt for GPT-5 gave Llama 3.1 70B 68.7% on HumanEval; its own best prompt gave it 79.5% ([arXiv 2512.01420](https://arxiv.org/abs/2512.01420), COLM 2026). In the other direction the loss was 2.4 points. This supports point 7.

## Set against Warden

| Point | Warden today |
|---|---|
| Small, single-purpose agents (1) | **Covered.** Eight tasks, each a fresh session with its own prompt, tools and result schema (PRD §5, [ADR 0001](../adr/0001-builtin-triage-task.md)). Splitting one further needs a replay win at the same budget ([ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md)) |
| Ordinary software in charge (2) | **Covered.** Code coordinates (ADR 0048) |
| No tool, no harm (3, 4) | **Covered.** Denied by default, tools allowed by exact name, no write credentials in a session ([ADR 0011](../adr/0011-credential-controller.md), [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md), [ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md)) |
| Own tests, not public benchmarks (5) | **Covered.** The replay set, and "a public benchmark score never qualifies a model" ([ADR 0022](../adr/0022-new-model-starts-paused.md)) |
| The right model for each job (6) | **Gap.** See below |
| Built for one model (7) | **Half covered.** A new model starts paused, and its settings have a profile ([ADR 0033](../adr/0033-per-model-interaction-profile.md)). Nothing says that the prompts it is compared on were tuned on the old model |
| Same model, provider and quantization (8) | **Covered.** The identity is the endpoint, the model id and the version or weights digest (ADR 0022) |
| Leave a working model alone (9) | **Covered in effect.** Warden never changes its own model. **Small gap:** a model the provider has withdrawn looks like an outage on every run (`runner/conformance.ts`, the `models` check) |

**What was found in the code.** `runtime.modelPool` is a list, but every task runs on its first entry: [`run.ts`](../../packages/warden/src/commands/run.ts) lines 210, 231, 247, 259, 291 and 313, and [`model-endpoint.ts`](../../packages/warden/src/commands/model-endpoint.ts) line 26. Only the effort word can differ by task. And a replay gives one verdict for the whole model: it must reach 90% on review findings **and** 90% on triage ([`replay.ts`](../../packages/warden/src/replay/replay.ts), `qualification`). ADRs 0019 and 0040 already say that a router may only pick "models qualified for that task". Nothing defines that, and no report could show it.

Warden's own figures hint that it matters. On 2026-11-28 two models were 2 points apart on blocking findings (42% and 44%) and 15 points apart on triage (44% and 59%) ([causes note](REPLAY-AGREEMENT-CAUSES-2026-11-28.md)). That was one run each, so it settles nothing.

## What Warden takes

All proposed. None adds a gate, a limit or a schedule, and none is judged on time.

| # | Point | Where |
|---|---|---|
| 1 | A replay gives a verdict for each task beside the overall one, and a task may name its own model | Amendment to [ADR 0022](../adr/0022-new-model-starts-paused.md); PRD §9. Whether a per-task verdict may count is the owner's question (PRD §12) |
| 2 | A comparison says which model the prompts were tuned on, and a model that loses gets one fair try on the development cases before it is called worse | Same amendment; PRD §11 |
| 3 | A model that the provider has withdrawn is named as withdrawn, not as an outage | Same amendment |
| 4 | The evidence on agents against skills | Added to ADR 0048 |

## Not taken

- **More and smaller agents as a goal.** No measurement in the talk supports it, and those found elsewhere point the other way.
- **A model as orchestrator over them.** The order of Warden's work is known, so code does it (ADR 0048).
- **A fixed limit on an agent's steps** ("if there's a runaway, that's bad", 7:05). The ruling of 2026-11-29 stands; ADR 0048 names how each loop ends.
- **Agents as installable packages, and his specification.** It makes TypeScript with its own runtime the standard. Warden's tasks are built in and take no task programs from outside (ADR 0001), and what the factory shares is written as OKF ([ADR 0038](../adr/0038-warden-is-the-maintainer-in-a-three-role-factory.md)). Version 0.1.0 is from one small company, and in the talk an open specification is still something they would "like to put out".
- **"Who cares which model it is."** Warden records the exact model on every verdict because that is how a bad one is found.
