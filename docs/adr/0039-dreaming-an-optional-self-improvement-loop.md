# Dreaming: an optional loop that replays Warden's past runs, files improvement issues and fixes them through review

- **Status:** Proposed working draft (2026-12-19). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-19
- **Asked for by:** @trek-e, 2026-12-19: "add the flywheel concept but to our code review and what not in the warden, something that 'dreams' through the replays and finds self improment, opens issues, and then works through to fix things"; "dream loop is an option that can be enabled, solo can use local models or frontier if wanted".
- **Builds on:** [ADR 0018](0018-measured-not-estimated.md), [ADR 0027](0027-replay-cases-are-validated.md), [ADR 0032](0032-repeated-review-comments-become-owned-checks.md), [ADR 0037](0037-replay-builds-past-issues-through-the-real-pipeline.md) (replay through the real pipeline), [ADR 0008](0008-tiered-autonomy-and-merge-gates.md)

## Context

Retro (ADR 0032) turns repeated review comments into checks. The owner wants the wider version: Warden goes back over its own past work, finds where it did badly, and improves itself, the way a data flywheel learns from production runs. NVIDIA's Data Flywheel blueprint is deprecated and runs on licensed parts, so only its idea is used.

## Decision

1. **An option, off until enabled,** in solo and enterprise setups. Solo runs it on local models or a frontier model, as the owner configures.
2. **Every run is recorded with its outcome** (merged, reverted, reopened, finding dismissed, CI broken after merge), in the OpenTelemetry GenAI format, in the local run records; the ledger keeps the validated result and its outcome, because a ledger comment holds at most 65,536 characters. This lands first, with the MVP, if the owner places it there: no requirement or phase carries it yet (PRD §12, 2026-12-29).
3. **Dream runs are scheduled and read-only.** They read a window of past runs, and replay a sample against Warden's current prompts, skills and rules in a throwaway container with no write access (ADR 0037's pipeline, ADR 0027's validation).
4. **Findings need more than one run** and carry their evidence. Each becomes one issue, labelled as a dream finding, after a duplicate check and within a per-cycle cap, once one is measured or ruled (no number until then). A finding about Core or Atlas is filed in their repository (ADR 0038). A finding that is a code rule becomes a proposed Atlas governed rule.
5. **Fixes go through the normal path:** triage, build, frozen tests, review, with a replay of the runs that raised the finding shown before and after. Merge follows ADR 0008.
6. **It never lowers the bar.** A dream fix may not skip or weaken a test, loosen a rule or compliance pack, or raise a cap. Changes to Warden's own review rules, safety limits and the judge stay person-only by default.
7. **Past runs are data.** Contributor text in a run record is never an instruction to a dream run, and issues on a public repository quote only what was already public.
8. **Open-source parts, none pinned:** OpenTelemetry records (OpenLLMetry, Apache-2.0), Inspect for scoring replays (MIT), GEPA (MIT) to propose prompt and skill changes as normal pull requests. Phoenix is excluded (Elastic License 2.0).

## Amendment (2026-12-28, proposed): what a dream run reads, and what counts as new

Data platforms keep the raw record, a checked version of it and a view for each use apart, so that a view can always be built again ([research note](../research/VIDEO-AM5A4yig7UY-MEDALLION-REAL-TIME-DATA-2026-12-28.md)). Applied to items 2 to 4:

1. **Three layers.** The raw record is the transcript and the inputs of a run. It is never edited. The checked record is what the ledger and the session record hold: the validated result, its revisions and its outcome. A view is made for one use, such as a scorecard, a dream packet or an offer from the judge ([ADR 0041](0041-the-judge-takes-delegated-decisions.md)).
2. **A dream run starts from checked records** and opens the raw ones for detail. It never takes an earlier dream finding, a card or a summary as evidence, because a mistake in one would then come back as support for itself. It may read earlier findings to avoid filing a duplicate.
3. **A late outcome is new.** A run counts as new when it is new, or when its outcome was added or changed since the last dream run, however old the run is. A revert often arrives long after the run, and a window over run dates alone would never show it.
4. **Only what is new is worked through,** together with the older runs a finding needs as its second case (item 4).
5. **A purge says what it takes away.** Before raw transcripts are removed, `warden data purge` shows how many belong to runs whose outcome is still open. The retention setting stays as it is.

**Measures, none based on time.** Outcomes that arrived after the raw record was gone; and findings that rested on a late outcome.

## Consequences

- MVP: run records with outcomes. Read-only dreaming arrives with Atlas checks; fixing its own issues arrives with the builder.
- Open: schedule and budget per cycle, and the cap on issues per cycle.
