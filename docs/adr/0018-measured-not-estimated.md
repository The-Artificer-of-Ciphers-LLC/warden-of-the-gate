# Measured, not estimated: weighted robust scorecards and untrusted self-assessment

- **Status:** Decided, except two proposals. Decided by @trek-e on 2026-11-26:
  - cited rules must resolve;
  - a live rate outside its limits pauses auto-merge for that model;
  - the maintainer lifts the pause after replay passes.

  Decided by @trek-e on 2026-11-27 ("Yes"):
  - the weighted, robust scorecard design, which replaces the earlier run-over-run comparison at the owner's direction;
  - safety metrics weigh more than throughput metrics by default;
  - the model scorecard's replay sets.

  Decided 2026-11-28: cost compared only on cases both configurations passed, with baselines per harness version and settings.

  Still proposed, working drafts: the treatment of self-assessment and abstentions, and attributing late outcomes to the merge cohort (2026-12-05).
- **Date:** 2026-11-25 (revised 2026-11-26 and 2026-11-27)
- **Decided by:** @trek-e for the cited-rule rule, the pause and how it lifts (2026-11-26), and for the weighted scorecard, its default weights and the model scorecard (2026-11-27), and for cost compared where both passed (2026-11-28); pending for self-assessment and abstentions
- **Research:** [Sumner, "How to Ship Millions of Lines of Agent-Written Code"](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md), candidate 4; follow-up research on [model scorecards](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#2-a-scorecard-that-catches-a-model-not-doing-what-we-expect) and [weighted, robust scorecards](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#3-a-weighted-robust-scorecard)

## Context

**Replay evidence update:** the selected eight-case repository-enabled retry
completed 8/8 cases versus 6/8 before, while review recall remained 0/3 and
triage matches 2/4. Multiple settings changed, and automatic routing did not
identify the same underlying model across trials. This is diagnostic evidence,
not a qualification or a model comparison. Saved reports now retain an
execution manifest and full accepted triage decisions; see the
[replay reference](../replay-reference.md) and
[research synthesis](../research/AGENT-HARNESS-EVALUATION.md).

PRD §11 lists what Warden tracks, and Retro reviews outcomes over a window (§5 Retro). Nothing compares those outcomes with a baseline, so a regression can hide inside a healthy-looking total.

Sumner ran a long agent project on an hourly scorecard that showed the previous and current version side by side, "so that way it was easy to see if numbers went up or down". His closing lesson was "if you're not actively re-measuring, then it's going to like get worse".

He also reports three model behaviors that bear on Warden's abstention and scope rules:
- the model "will try to like size up everything to judge whether or not it's worth working on";
- it is easily convinced "that like your measurements are good um when they're not good";
- it "talks itself into making up rules".

These are one practitioner's observations, not measurements.

On 2026-11-26 @trek-e rejected a plain previous-run comparison: "Scorecard should be intelligent with weights and medians not just how'd it do compared to previous." He asked for established practice. The design below follows statistical process control (NIST/SEMATECH), robust statistics (Iglewicz and Hoaglin, via NIST), composite-indicator construction (OECD/JRC), SLO alerting (Google SRE Workbook) and eval statistics (Anthropic).

Warden already treats model self-reported success as untrusted (§5 Review). It does not say the same about the model's estimates, its reasons for abstaining, or the rules it cites.

## Decision

### Decided 2026-11-26 (@trek-e)

- **Cited rules must exist.** When a session cites a rule, policy or constraint to skip, narrow or abstain from work, Warden resolves the citation to one of:
  - an `.github/ORDERS.yaml` entry;
  - a `.github/warden.yml` key;
  - approved spec text on the trusted base.

  A citation that does not resolve is a finding on the session's output. The item returns to its previous state, with the unresolved citation shown.
- **Out of limits pauses auto-merge.** When a model's live rate goes past its control limit, Retro flags it and auto-merge pauses for that model. Its other work continues, but its verdicts cannot make a PR eligible for auto-merge until the pause is lifted.
- **The maintainer lifts the pause, after replay passes.** Only the maintainer clears a paused model, and only after its regression set passes again on replay. The live rate drifting back inside its limits does not lift it: with auto-merge paused, the live sample is small and no longer reflects auto-merge work.

### Weighted, robust scorecard (decided 2026-11-27, @trek-e)

Each part of the design follows one of the sources named above.

- **Each metric is judged on its own first.** Every §11 metric has:
  - a direction (higher or lower is better);
  - a weight;
  - its own limit.

  No metric that can pause auto-merge can be offset by good scores elsewhere. The OECD/JRC handbook calls this compensability: in a weighted sum, a deficit in one indicator is hidden by a surplus in another. So the pause is triggered per metric, never by the composite (decided rule above).
- **Baselines use medians, not means.** Each metric's baseline is the median of a rolling window of prior comparable runs (same repository class, model and task contract). Its spread is the median absolute deviation (MAD). A run is scored by the modified z-score, M = 0.6745 × (x − median) / MAD. |M| > 3.5 marks it as an outlier for review (Iglewicz and Hoaglin's cut-off, per NIST). Medians and MAD keep one unusual PR or one bad run from moving the baseline the way a mean and standard deviation would.
- **Drift and spikes need different windows.**
  - Rates (overrides, dismissed findings, abstentions, reverted merges) use a p-chart on a long window for sudden shifts.
  - An EWMA chart (λ about 0.2 to 0.3, NIST) catches slow drift that no single point shows.
  - As in the Google SRE Workbook's recommended multiwindow alerts, a limit counts as breached only when the long window and a short recent window both show it. Requiring both cuts false alarms, and the short window stops the alert soon after the problem ends.
- **Low volume is said, not hidden.** A rate over a handful of PRs swings wildly; the SRE Workbook's example is one failure in ten requests reading as a 10% error rate. Below a configured minimum sample, the card shows "insufficient data" instead of a verdict. Warden then leans on what the SRE Workbook lists for low-traffic services:
  - synthetic work (the replay sets below);
  - pooling across repositories for the same model;
  - a longer window.
- **Weights are explicit, owned and tested.**
  - Weights live in `.github/warden.yml`, set by the maintainer, and are shown on the scorecard.
  - By default, safety metrics (escaped defects, reverted factory merges, maintainer overrides) weigh more than throughput metrics (decided 2026-11-27).
  - The OECD/JRC handbook treats the choice of weights and aggregation as something to test for robustness. So Retro also reports whether the scorecard's verdict changes under equal weights.
- **The composite is a summary, never a gate.** The weighted composite is for the trend line. It is always shown broken down into its metrics, so a reader can see what moved it (the OECD/JRC "back to the data" step: composites "should be transparent and fit to be decomposed").
- **Uncertainty is shown.** Every score carries a standard error and a 95% interval, clustered by repository or PR. Model comparisons use paired differences on the same cases (Anthropic, statistical evals).
- **The previous run is one column, not the baseline.** The card still shows the last comparable run beside the current one, because a change is easy to see that way (Sumner). Judgement uses the rolling median baseline and limits above.

### Model scorecard (decided 2026-11-27, @trek-e)

These parts follow Anthropic's guidance on agent evals and on eval statistics, and Google's code-review ML acceptance metrics (sources in the research note).

- **Replay sets with known answers.**
  - The §11 replay corpus is split into a regression set (expected near 100%; any drop is a regression) and a capability set (hard cases).
  - Each case has a recorded expected outcome. The sets include cases that should raise a finding and cases that should not.
  - Start from 20 to 50 real failures, and add every escaped defect.
  - Capability cases graduate to the regression set once passed reliably.
- **Scored per model, on every change.** The sets run on every model, harness, prompt or configuration change and on a schedule, separately for each model in the pool. Cases that decide auto-merge report pass^k over repeated trials, meaning every trial must pass.
- **Live rates per model and task contract.** These come from ledgers:
  - maintainer override rate;
  - findings dismissed versus acted on;
  - abstention rate;
  - rework loops per item;
  - factory merges later reverted.

  Each rate is scored and limited as in the weighted, robust scorecard above.
- **Graders are calibrated, and transcripts are read.**
  - A model-graded score is checked against maintainer decisions before it counts, and it never decides a gate (PRD §11).
  - Retro samples session transcripts each window.
  - Retro flags a regression set that has sat at 100%, so new cases get added.

**Built so far (2026-12-11, issue 101):** the weighted, robust scorecard runs on replay rates in `warden metrics`, and `warden model-pause raise` submits a pause for a breach ([replay reference](../replay-reference.md)). Fixed in code because this text leaves them open: the baseline is the configured number of reports before the newest; the long and short windows compare pooled rates with the limit; the EWMA's mean and spread come from the baseline reports' rates. Not fed: live rates, which have no per-model record.

**Built so far (2026-12-11, issue 102):** case tiers in the replay set, pass^k per tier over repeated replay reports, regression drops, the 100% flag, graduation candidates, and the paired comparison with cost over the cases both passed, all in `warden metrics` ([replay reference](../replay-reference.md)). Not built: live rates per model, scheduled runs on every change, grader calibration and transcript sampling. No set carries tiers yet.

### Decided (2026-11-28): cost compared only where both passed

**Decided 2026-11-28 (@trek-e): "Merge" on PR 175, in answer to "Merging it is your yes to the four proposals."** Research: [Hugging Face, "Introducing harness adapters"](../research/HARNESS-ADAPTERS-AT-SCALE.md), lesson C. The post reports tool calls and tokens "on tasks both solve" when it compares two models (Adapter merging evaluation results). A model that gives up early spends little, so a cost figure over all cases can reward failure.

- **Cost compares like with like.** When two models or configurations are compared on tokens, tool calls, wall time or memory, the comparison uses only the cases both passed, and shows how many those were. Per-model budgets (PRD §9) are still measured over all runs, because a budget must hold for failures too.
- **Baselines are per configuration.** A baseline window holds runs of the same repository class, model and task contract, as above, and also the same harness version and settings ([ADR 0022](0022-new-model-starts-paused.md) amendment). The post's authors say results cannot be compared across harnesses (Evaluation setup).

### Still proposed (2026-11-25)

- **Self-assessment is a claim, not evidence.** A session's estimates of effort, impact, risk or feasibility, and its "not worth it" or "infeasible" reasons for abstaining, are recorded as model claims on the item. They never satisfy a gate and never close an item on their own.
- **Abstentions are revisited.** Retro lists abstentions whose stated reason was a model estimate, so the maintainer can see whether the factory is talking itself out of work it could do.
- **Hypothesis (2026-12-05): outcomes that arrive after a run belong to the merge cohort, not to the window where they were noticed.** Reverted factory merges, escaped defects and maintainer overrides after merge are known only some time after the PR merged, so the newest window undercounts them by construction, and the short window of the two-window rule is the most affected. The ledger records each such outcome against the PR (and so the merge date) it belongs to. The card shows the newest cohort's rate as "still maturing", beside the merge-to-outcome delay measured from the ledger for earlier cohorts, and no verdict or auto-merge pause is drawn from a maturing cohort alone. No delay value is set here: it comes from the ledger. Confirmed if, on the first pilot ledger, a material share of reverts or escaped defects arrive after the window in which their PR merged; dropped if none do. Basis: the counting argument above, prompted by the closing advice of [Mahdid](../research/TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md#proposed-changes) that outcomes can be delayed; the talk gives no evidence of its own.

- **Proposed (2026-12-10): the merge branch's own checks are a post-merge outcome.** For each PR Warden merged, Sweep reads the result of the repository's checks on the merge commit, on the branch the PR merged into, and records it in the ledger against that PR and so its merge cohort. A failure is recorded as a *post-merge check failure*, its own outcome type: it is not counted as an escaped defect until a maintainer confirms the PR caused it, because a red branch can come from a flaky check or from another merge landing at the same time. Retro lists every such failure with the PRs merged since the last green run on that branch, and `warden status` shows the count. Warden never reverts on it. A merge commit on which no check ran is shown as "no checks ran", never as green. The scorecard shows the rate as its own metric; whether it joins the safety metrics whose limit breach pauses auto-merge (the 2026-11-26 decision above) is the owner's ruling, not proposed here. Basis: [Finch](../research/TALK-FINCH-SAFE-SOFTWARE-FACTORY.md) (Sonar) names verification after deployment as a loop of its own; Warden does not deploy, so the part it can check is the branch it merged into. On the pilot, `test.yml` runs on push to `next`, so the signal exists there today. The talk gives no evidence of effect.

## Consequences

- Sessions must emit citations in a structured field, not prose, so Warden can resolve them. This touches the task output schemas.
- The scorecard itself adds no model work; it is a report over existing ledgers. The model scorecard does add work: repeated replay trials per model, run on each change.
- Baselines and limits need a window of normal operation first. Until it exists, the card shows rates without limits and says so. A first run says so instead of showing a comparison.
- The low-volume floor means a quiet repository may never reach a live verdict. There, the replay sets carry the signal.
- More abstentions may surface as findings at first, which is the point: they become visible instead of silent.
- No authority changes. Retro still only proposes, and only the maintainer lifts a pause.

## Evidence (2026-12-12): candidate measurements from two talks

Neither talk's transcript was obtained; both notes rest on the video description and first-party pages. Proposals, not applied, and none is a gate, a target or a limit:

- **Fix share.** Factory reports that 21 of 61 implementation features in one self-reported run were fixes found by independent validators ([Alvoeiro note](../research/TALK-ALVOEIRO-EARNING-AUTONOMY-MISSIONS-TO-WORKSTREAMS.md)). Candidate: Rework rounds and blocking Review findings per factory PR, compared run over run. One vendor run is not a baseline.
- **Evidence before code.** Factory's Missions write the validation contract before any feature (same note). Candidate: the share of merged factory PRs whose acceptance evidence existed before the implementing session started ([ADR 0014](0014-frozen-acceptance-tests.md)).
- **Findings with proof.** A talk description names reviews backed by reproducible findings ([Meijer note](../research/TALK-MEIJER-LOW-HANGING-FRUIT.md); no measurement given). Candidate: the share of Review findings that carry a runnable reproduction, and the rate at which the maintainer upholds a finding with one against a finding without ([ADR 0016](0016-verification-loop-and-test-quality-evidence.md)).

## Evidence (2026-12-12 audit): candidate measurements from earlier notes

Proposals, not applied; none is a gate, a target or a limit.

- **By work kind.** Report replay agreement, auto-merge rate and reverts per work kind (bug, feature, dependency, docs, chore), because a docs-heavy mix raises every rate ([factory claims note](../research/FACTORY-CLAIMS-VS-EVIDENCE.md)).
- **Human touch-ups.** Count pushes by a maintainer or contributor to a factory PR before it merges (same note; its 15.4% figure is from a preprint and is no Warden baseline).
- **Late findings on unchanged code.** Tag a finding raised on lines an earlier review of the same PR passed, and report the rate and how often the maintainer upholds one. Whether such a finding counts toward the three contributor fix rounds is an owner question (same note, section 3.6).
- **A calibrated confidence drop.** Where the maintainer selects dropping findings below a confidence level (PRD §5 Review), report on the replay set the share of dropped findings the maintainer would have kept, with the setting, and again on a model change (same note, section 3.4).
- **Counter-metrics.** Pair a rate that can be gamed with the one that exposes it: "zero re-reviews" with the count of changes no review saw, and quick merges of factory PRs with escaped defects ([pitfalls note](../research/PITFALLS.md)).
- **By session length.** Report replay results by turn count or peak prompt tokens, to test whether long sessions are the ones that miss ([Kumar note](../research/TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md); [Ableidinger note](../research/TALK-ABLEIDINGER-VIBE-VS-AGENTIC.md), which also proposes a measured usable context length per model).
- **A three-way replay verdict.** Passed, scored (every gate passed, a tracked threshold missed) or failed, so breaking a rule and slipping on a metric read differently ([Mastra note](../research/MASTRA-COMPARISON.md); the shape only).
- **One run is not a cost result.** A paired interval that excludes zero occurred between runs that differed in nothing, so a claimed cost effect needs repeated runs of both arms ([variation report](../research/QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md)).

## Proposed (2026-12-30): the prompt belongs to a baseline, and tuned cases are scored apart

From the podcast "AI That Works", set against Warden's code ([research note](../research/PODCAST-AI-THAT-WORKS-2026-12-30.md)).

- **A prompt digest in every report.** The model scorecard above runs "on every model, harness, prompt or configuration change". The configuration key that groups reports (`config/profile.ts`, read by `comparableRuns`) holds the model, harness, settings, tool surface and skills, and nothing of the prompt. Two prompts therefore share one baseline. Each report should save one digest over the rule table, the fixed prompt text and the result schema, whose field names the model also reads, and baselines are split by it. Older reports have none and are shown as "prompt not recorded". This changes how reports are compared. It does not change what requalifies a model, which the owner ruled is "Major or settings only" ([ADR 0022](0022-new-model-starts-paused.md)).
- **Cases added since the last prompt change are scored on their own line.** A case that was looked at while the prompt was changed says little afterwards. In one public project all 21 cases worked on passed, and 306 of the other 329 did. Each case needs the date it joined. A case that joined because today's setup failed it is unfair to today's setup, so some are added at random from closed issues.
- **"Did not run" stays apart from "wrong".** An upload limit, a server error or a broken tool is not a wrong answer. In the same project four of nine misses held against one model were a file-size limit.

## Proposed (2027-01-01): a session's tokens are counted whole, and by kind

From Sewell on the cost of agent loops, set against Warden's code ([research note](../research/TALK-SEWELL-HIDDEN-COST-OF-AGENT-LOOPS.md), finding 1).

- **A total for each session, in five kinds:** new input, input read from the cache, input written to the cache, output, and reasoning. Today the record holds the largest request and the last turn, so no cost in tokens can be compared, although this ADR, [ADR 0044](0044-every-part-must-beat-its-absence-on-replay.md) and [ADR 0048](0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md) all ask for one.
- **The kinds are never added into one number.** In one measured loop, 58% fewer tokens cost 33% more, because the tokens saved were the cheap ones.
- **The largest request counts the whole prompt:** new, read and written. By OpenCode's source, the `tokens.input` that Warden reads leaves out the cached part. "Largest input tokens in one request" in the December replay reports is then too low wherever a prompt was partly cached, and a limit set from it (PRD §9) would be too tight. The window guard, off by default, has the same fault.
- **A kind the endpoint doesn't report is unknown, never zero.** One gateway in front of Anthropic models had its cache writes recorded as ordinary input.
- **First step, no model:** look for the `cache` fields in the message lists that the replay traces already keep. If they are there, recount the December runs and say by how much the largest request was understated. If they aren't, one session against a stand-in server that reports cached tokens settles it.

## Open questions for the owner

1. ~~Adopt the run-over-run scorecard for Retro and scan reports?~~ Replaced 2026-11-26 at the owner's direction by the weighted, robust scorecard. ~~Adopt that design?~~ Decided 2026-11-27: yes.
2. ~~Must a cited rule resolve to real ORDERS, config or spec text?~~ Decided 2026-11-26: yes.
3. ~~Adopt the model scorecard (replay regression and capability sets per model with intervals)?~~ Decided 2026-11-27: yes.
4. ~~When a live rate leaves its control limits, is that a Retro finding only, or does it also pause auto-merge?~~ Decided 2026-11-26: both.
5. ~~What lifts the pause?~~ Decided 2026-11-26: the maintainer clears it, after the regression set passes again on replay.
6. ~~Default weights: should safety metrics (escaped defects, reverted merges, overrides) outweigh throughput metrics by default?~~ Decided 2026-11-27: yes. The rolling baseline length and the low-volume floor are left to build planning.

## Related

- PRD §5 Implement, §5 Retro, §9, §11
- PR #47 ruling 6 (independent reviewer; "we build statistics")
- ADR 0010 (declarative standing orders)
- PR #47 proposal ADR 0016 (verify-and-continue loop)
