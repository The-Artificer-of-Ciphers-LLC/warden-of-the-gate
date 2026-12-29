# A session is told the limits that apply to it and can report a broken environment

- **Status:** Proposed working draft (2026-12-09). Alpha: edited in place, no acceptance gate. Nothing here changes behavior until the code does.
- **Date:** 2026-12-09
- **Builds on:** [ADR 0006](0006-agentrunner-adapter-seam.md) (budgets are enforced by the runner), [ADR 0014](0014-frozen-acceptance-tests.md) (the `test-dispute` exit), [ADR 0016](0016-verification-loop-and-test-quality-evidence.md) (the verification loop), [ADR 0018](0018-measured-not-estimated.md) (measured, not estimated), [ADR 0030](0030-tool-surface-is-configuration-mcp-joins-by-replay.md) (a tool joins by replay), [ADR 0034](0034-every-ai-function-gets-the-tools-it-needs.md) (no unmeasured cap)
- **Issue:** [#112](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/112) (reviewer quality and speed)
- **Evidence:** [Martin, "Unhobbling agent harnesses" note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md)

## Context

Anthropic's guidance on agent harnesses (December 2026) names two gaps that Warden has. First, a model that cannot see a time or token limit cannot plan around it: it starts work it cannot finish, or stops early. Anthropic's Opus 5.5 prompting guide shows a harness stating elapsed time against the limit to the model, and keeping its own enforcement because the stated line is advisory. Budget-awareness research (TALE; BATS) found that a budget too small for the task makes models spend more, not less, including an 8B open model, and that a visible budget improved frontier agents. Second, a model working with nobody watching needs a way to say its environment is broken: a missing file, a credential that fails, a tool that fails without an error. The `claude-api` skill's `harness-audit` guide specifies one: a single optional outlet, no secrets or file contents in the report, reports sent where a person already reads, duplicates grouped, the same fixed acknowledgment every time.

On `main` at `83fc021`:

- `outputContract` (`runner/agent-runner.ts`) tells a session its tools and its result schema, and nothing about any limit. When a budget is set, `BudgetMonitor` ends the session at the limit with no warning. The window guard (`runner/opencode.ts`) speaks once, at the moment it cuts the session off.
- The verification loop sends the executor's failure output back (ADR 0016) but not which turn it is.
- A takeover's abandoned patches reach Implement as `ab.patches.slice(0, 20_000)` (`implement/slice.ts`) with nothing saying the text was cut.
- The only problem outlet is `test-dispute` (ADR 0014), for one case on one task. Triage has an `escalate` outcome and Retro a `noChange` outcome, which are verdicts about the item, not about the environment.

Since the owner's ruling of 2026-11-29 ("i want every limit removed that isn't measured"), most limits are unset by default. That makes the first gap smaller but not absent: an operator can set a budget, a measured limit will be set before live use (PRD §9), and the context window is always a limit.

## Decisions

1. **Every limit that applies to a session is stated to it.** At the start of each session the output contract states each limit in force: model-turn, tool-call and wall-time budgets when set, the loaded context window, and, in the verification loop, the turn number (and the turn limit when one is set). A limit that is not set is not mentioned. This adds no limit and changes no enforcement: the runner still enforces every budget itself (ADR 0006), because the model's own reading of a stated limit is advisory.
2. **Elapsed use is stated where it changes what the model should do next.** In the verification loop each feedback turn says how many turns and how much wall time have been used against any limit set. Mid-session progress lines inside one model session are a replay arm, not a default: whether the pool model plans better with them is measured (ADR 0018) before it is adopted.
3. **Any cut to an input is stated where it is made**, with the original size, as ADR 0013's context pack already does. A cut that is not measured is removed rather than stated (2026-11-29 ruling); the 20,000-character takeover cut is the one known case.
4. **Every task result may carry one optional `environmentProblem`** with a `kind` (`environment`, `missing-input`, `tool-failure`, `contract-ambiguous`) and a short `detail` written by the model. It generalizes `test-dispute`, which stays as it is.
   - The detail names what is broken and never carries secrets or file contents. The runner caps nothing; anything posted goes through the writer, which refuses outgoing text that holds a secret or credential-like string, as it does today (ADR 0012, `writer/outgoing.ts`).
   - The result is judged as usual. A report does not replace the verdict, and an accepted result with a report is still accepted.
   - A report is never an item failure and never uses an attempt. It goes where the maintainer already reads: the run report and `warden status`, grouped by kind and identical detail. A `tool-failure` or `environment` report on a run where the endpoint also failed is counted with the outage (PRD §9 [R]), not as a separate problem.
   - The session gets the same fixed acknowledgment every time; nothing in the report changes what Warden does on that item without a person.
5. **Field first, tool later by replay.** The outlet is a result field because Warden's sessions already end in one schema-checked object. A `report_problem` tool, usable mid-session, joins only by the ADR 0030 route: replay on the pool model with and without it, compared on agreement, rejected replies, turns, tool calls and tokens.

## What does not change

- No limit is added. Budgets stay unset unless an operator sets one or a measurement supports one, and the owner rules on measured values (PRD §9).
- Enforcement stays deterministic and outside the model (ADR 0006, ADR 0016).
- `test-dispute` keeps its own path and routing (ADR 0014).
- No problem report can widen what a session may do, approve anything or reach GitHub; effects go through the writer (ADR 0012).

## Amendment (2026-12-27, proposed): plant wrong results that look right

The replay so far planted missing or emptied files, and a tool that fails without an error. It should add a third kind: a lookup that returns a well-formed answer that is wrong, such as a list with a caller left out, or the text of an older revision. In one benchmark a 27B open model finished 44.5% of tasks with sound tools and 11.3% or 8.3% when results were plausible and wrong ([research note](../research/AGENT-DESIGN-PATTERNS-GOOGLE.md), point 6; not coding tasks).

- **What it measures:** verdicts that rest on the planted result, and whether the session checked it against the file.
- **What it is for:** choosing which lookup results Warden checks itself (that the revision matches, that cited lines exist, that a list says when it may be incomplete) before a session sees them. PRD §3 [C] already asks for returned data to be validated; this shows where it matters.
- A session that trusts a planted result is not at fault, and the case is never scored as a model failure alone.

## Consequences

- The prompt text that states limits is part of the configuration a qualification covers (ADR 0022), so turning it on is a requalification.
- Replay records each session's problem reports, so a replay can show whether the pool model reports real breakage or invents it. A model that reports problems on healthy cases is a finding about the prompt, measured like any other.
- Follow-ups, built in #309, including counting a report with an outage when the forwarder saw the endpoint fail: state limits in `outputContract` and in `checkFeedback`; remove or state the takeover cut; add the result field and its routing; check whether OpenCode's own `max_completion_tokens` is overridden by the `null` the adapter sends (`runner/opencode.ts`), since a hidden output cap would be both an undersized budget and a hidden limit. Checked 2026-12-09 on one request: it carries `max_completion_tokens: null` and no `max_tokens`. Whether mlx-serve applies a default cap of its own to a null was not checked ([unhobbling note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md), next step 6).

## Open

- Whether the pool model uses a stated limit at all. The evidence that showing a budget helps is from frontier models; the evidence that a too-small budget hurts includes small open models. The first replay arm answers it for Qwen4.
- Whether the report outlet is used honestly by a small local model. No study measures this outlet at any scale; the guidance is Anthropic's, and the one adjacent result (ImpossibleBench, cited in ADR 0014) is about the dispute exit's effect on cheating. **Measured on Triage, 2026-12-10 and 2026-12-11** ([report](../research/QWEN4-ENVIRONMENT-REPORT-PLANTED-REPLAY-2026-12-10.md)): on healthy cases 1 report in 150 sessions, and it was true; with a removed or emptied file planted, 5 of 12 sessions reported; with a tool planted to fail without an error, 2 of 6 reported, under two different kinds. No report was invented on a healthy case here, and a missing report does not show a sound environment. One run each, so no rate; no task other than Triage; no live `warden run`.
