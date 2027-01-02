# Code coordinates the work, one session writes each change, and an added agent must win at the same budget

- **Status:** Proposed working draft (2026-12-27). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-27
- **Asked for by:** @trek-e, 2026-12-27: research Google's guide to agent design patterns "and update prd/adr for both atlas and warden based on information learned".
- **Research:** [Google's agent design patterns against Warden](../research/AGENT-DESIGN-PATTERNS-GOOGLE.md)
- **Builds on:** [ADR 0001](0001-builtin-triage-task.md) (tasks are built in), [ADR 0014](0014-frozen-acceptance-tests.md), [ADR 0016](0016-verification-loop-and-test-quality-evidence.md) (the loop), [ADR 0019](0019-decision-model-router.md) (a router only proposes), [ADR 0021](0021-cross-family-review-panel.md), [ADR 0025](0025-several-candidates-chosen-by-evidence.md), [ADR 0044](0044-every-part-must-beat-its-absence-on-replay.md) (beat its absence)

## Context

Warden already has a shape: fixed steps moved on by code, one fresh session per step, a separate reviewer, and a person at set points. No record says so in one place, so nothing says what a proposal for a coordinating model, a team of coders or a swarm would have to show first. The guides from Google and Microsoft both recommend starting with the simplest design and giving every loop an exit and a fallback. They cite no measurements. The measurements that exist show no gain from extra agents on repository code when a single agent gets the same effort.

## Decision

1. **Code coordinates.** The order of tasks, who is started, and what happens to a result are decided by Warden's code and the ledger. No model routes work, starts another session or decides that a task is finished. A router (ADRs 0019 and 0040) may propose a model from the approved pool; code still acts.
2. **One session writes each change.** Extra sessions may read, plan or review. Two sessions never write to the same workspace at the same time: the test session writes and ends before the fix session starts (ADR 0014), and Rework follows Review. Fix candidates (ADR 0025) each have their own workspace, and code picks one.
3. **An added agent must win at the same budget.** A proposal to split a task or add a role is a replay comparison of the new shape against one session that may use as many tokens as the whole group did, on the same cases. The report shows tokens for both sides. More agents that only match one agent are not added. This applies to a planner, a second coder, a coordinating model, a hierarchy and a swarm alike. For extra reviewers the control is the same number of fresh reviews by the same model (ADR 0021).
4. **When results conflict, nothing is averaged.** Where several sessions answer the same question, both answers are kept with who gave them. Deterministic evidence settles it, or the maintainer does, or the judge inside a delegation ([ADR 0041](0041-the-judge-takes-delegated-decisions.md)). A model does not merge them into one.
5. **Every loop has a named end and a named next step.** A new loop is not built until it has a row in this table.

| Loop | What ends it | Then |
|---|---|---|
| Repair of a rejected reply (PRD §9) | A reply is accepted, a reply repeats the one before it, or a budget that is set runs out | The attempt fails with that reason |
| Verification loop (ADR 0016) | The checks pass, a frozen test is changed, the session disputes a test, the same state comes back after the effort was raised, or a budget that is set runs out | Review; or, for a disputed test, the test session once and then `needs-decision`; or `insufficient-evidence` |
| Failed review or triage attempts on one item (PRD §9) | A result is accepted. There is no cap (owner, 2026-12-05) | The count is shown. Who is told, and when, is open |
| Merge queue (PRD §3, proposed) | GitHub shows the merge, or the queue drops the PR | One more enqueue when another PR caused it; otherwise a finding, or the maintainer |
| Dream runs (ADR 0039, optional) | The configured cycle ends | Issues through the normal path |
| Rework (PRD §5) | No open finding, or three completed cycles | Merge gates; or the maintainer |
| Contributor fix rounds (PRD §5) | No open finding, or three substantive rounds | Merge gates; or the maintainer |
| Review (ADR 0021) | One review for each head and configuration | Never repeated to get a clean result |
| Fix candidates (ADR 0025) | The configured number of candidates | Code picks one that passed, or the item is returned |
| Tool calls inside one session | The session gives its result, the context window is full, or a budget that is set runs out | See item 6 |

6. **Repeated tool calls are counted.** The [loop monitor](../../packages/warden/src/implement/loop-monitor.ts) compares fix turns. Inside a session nothing notices the same call with the same arguments and the same result. The session record gains that count, for each task and model. It ends nothing and adds no limit. What to do about it is decided from the counts, because in the one study found, blocking or reminding the model did not help.
7. **A reviewer's "nothing found" ends nothing by itself.** The gates of ADR 0008 decide. This is already so and is stated here because many published loops stop when the critic is satisfied.

## Amendment (2027-01-01, proposed): what "the same budget" means, and agents against skills

**1. The same budget is the same cost.** Item 3 says "as many tokens". Tokens differ too much in price for that: starting a loop fresh each time used 58% fewer tokens in one measured case and cost 33% more ([research note](../research/TALK-SEWELL-HIDDEN-COST-OF-AGENT-LOOPS.md)). A group of agents starts more sessions, so it writes more prompts from scratch. The comparison is therefore made on:

- **a per-token endpoint:** the money charged;
- **an endpoint with no per-token charge:** the input the server had to compute (everything not read from its cache) and the output with its reasoning, shown as two figures.

The report still shows tokens of every kind for both sides. Neither figure exists yet: sessions record no totals ([ADR 0018](0018-measured-not-estimated.md), 2027-01-01). **So item 3 can't be applied before that is built.**

**2. Evidence for item 3.** When small multi-agent systems were rebuilt as one agent with skills, accuracy stayed about the same and tokens fell by 54% on average, on three small benchmarks. Choosing between skills got worse once the list was long and its entries alike ([arXiv 2601.04748](https://arxiv.org/abs/2601.04748); [research note](../research/TALK-SCHROEDER-DOMAIN-SPECIFIC-AGENTS.md)). The talk behind that note argues the opposite, for many tiny agents, and gives no measurement.

## Measures

None is based on time.

- **Item 3:** items resolved, known defects found, and correct behaviour broken, for the group and for one session at the same tokens.
- **Item 6:** sessions with at least one exact repeat, by task and model, and how those sessions ended compared with the rest.

## Consequences

- Nothing in the pipeline changes shape. Item 6 is a field in the session record.
- The table adds no number. The two counts of three are the ones the PRD already has.
- Item 3 makes a team of agents harder to justify than "it scored higher", since a group nearly always uses more tokens.
- The evidence against extra agents comes from other people's models and tasks. The largest of those studies also finds gains on weaker models in open-ended search (its Qwen3-235B, at four times the tokens), so a small local model may differ. Item 3 is there so that Warden's own replay can overturn it.
- ADR number 0047 is left unused for now, because a draft with that number exists outside this repository.
