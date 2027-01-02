# Every skill, role and pipeline stage must keep beating its own absence on replay

- **Status:** Proposed working draft (2026-12-21). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-21
- **Asked for by:** @trek-e, 2026-12-21, for Apple's *Agentic coding practice* Episode 5, "Beyond the task".
- **Research:** [Apple, Agentic coding practice Episodes 3 to 5](../research/TALK-APPLE-AGENTIC-CODING-PRACTICE-EPISODES-3-5.md)
- **Builds on:** [ADR 0018](0018-measured-not-estimated.md), [ADR 0021](0021-cross-family-review-panel.md), [ADR 0035](0035-skills-are-trusted-base-guidance-loaded-by-task.md), [ADR 0037](0037-replay-builds-past-issues-through-the-real-pipeline.md), [ADR 0039](0039-dreaming-an-optional-self-improvement-loop.md)

## Decision

1. **Beat the baseline.** A skill, prompt, agent role or pipeline stage joins Warden only when the replay cases come out better with it than without it, and it is checked against its absence again when the models change. One that no longer helps is proposed for removal, which an optional dream run can do. "Better" is the test for adding a part. A part already in place is removed when its trimmed arm is not worse (ADR 0028). A part the owner ruled in (frozen tests, the mutation check, tools by default) is measured the same way, and only the owner removes it. For Atlas this decides whether Warden uses a lookup or a rule kind, not whether Atlas keeps it (added 2026-12-29).
2. **Cases grow from real failures.** A new case starts from one real failure; old cases keep running, so a change that fixes one case and breaks another is seen.
3. **Skills carry process, not documentation.** A skill holds the phases of a job and why they are there. Knowledge belongs in OKF concepts, types and API docs.

## Amendment (2026-12-27, proposed): the same budget on both sides

Where item 1 tests an added agent, role or pass, the run without it may use as many tokens as the run with it. Otherwise the comparison shows what more tokens buy, not what the part buys. "As many tokens" means the same cost (ADR 0048, amendment 2027-01-01). The rule and its measures are in [ADR 0048](0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md); the evidence is in the [research note](../research/AGENT-DESIGN-PATTERNS-GOOGLE.md).

## Consequences

The cross-family review panel (ADR 0021) and every skill, once one is assigned (none is today), are held to item 1.
