# Evidence-led debugging and dependency-aware agent handoffs

- **Date:** 2026-12-01
- **Status:** Research synthesis and proposed experiments, not a new runtime or ADR approval.
- **Scope:** Both requested debugging articles, the recent replay/trace evidence, and task decomposition for large repository context.
- **Code inspected:** working tree based on `97091a211bd0500edee155a5bcb9e9ff90c15591`, including the uncommitted harness corrections. This is not a description of that commit alone.
- **Method:** Direct synthesis after the original research task stalled. Sources below were read directly; no unreturned agent findings are treated as evidence. External research received no private repository content.

## Recommendation

Improve the investigation and the evidence handed between sessions before adding a
general multiagent runtime. Start with a sequential experiment:

**investigator -> trusted executor -> fresh reviewer**

Use the same explicitly selected model/configuration for the model-backed stages
where routing can establish that identity. Let the investigator follow relevant
repository dependencies and propose discriminating probes. The executor, not the
investigator, records what actually ran. The reviewer receives those observations,
their limitations, and the original change and repository access, not an asserted
golden answer.

For genuinely separable work, test dependency-aware workers with explicit shared
contracts and an integration pass. Do not divide a continuous failure trace into
arbitrary file counts, token counts or agent quotas.

These are Warden design recommendations, not measured performance gains. They do
not require a model replacement, cross-family routing, a new framework or new
output, prompt, tool, turn or time caps.

## 1. What the requested articles support

| Source | Useful concepts | Verification and limits |
|---|---|---|
| [Perplexity AI Magazine: How to Debug Code With AI][magazine] | Define expected/actual behavior and environment; separate observations from inference; compare hypotheses; reproduce before patching; minimal fixes; retain a debugging record; review test changes. | A secondary practical article. Its references often identify documentation or papers without a precise supporting passage. Do not import its model rankings, expert quotations or productivity claims as evidence. The useful workflow is compatible with the primary sources below; it does not establish a Warden success rate. |
| [IBM Think: What is AI debugging?][ibm] | Supply the exact failure, relevant code and tests; connect diagnosis to runtime observations; recognize cross-file context; verify proposed fixes. | IBM is the publisher, but its performance discussion summarizes other studies. Follow claims to their owners. Its ChatDBG example supports inspecting execution state, not assuming any particular debugger or provider must be adopted by Warden. No quoted benchmark figure becomes a Warden threshold. |

We do not adopt the magazine's "junior debugging partner" characterization. The
operational question is whether a capable model has a correct task, usable tools,
relevant context and feedback that distinguishes explanations. Tests apply to
the whole system, including the evaluator.

### Primary-source checks

| Finding from its source | Warden implication | What it does not establish |
|---|---|---|
| [ChatDBG's own repository][chatdbg] describes driving `pdb`, `gdb` and `lldb` to inspect program state and answer causal questions. | Runtime evidence is a useful input to diagnosis; preserve commands/observations separately from model assertions. | No claim that ChatDBG's published accuracy transfers to Warden, its languages, or its configured model. No dependency adoption proposed. |
| [SWE-agent's ACI documentation][aci] reports that tool interface design affects results and describes explicit file navigation and search feedback. | Test the actual advertised tools and their behavior, including empty results and pagination. Our nonexistent `list` instruction was a system defect. | Its 100-line viewer setting is not a universal optimum and is not a reason to add that cap here. |
| [Building effective agents][agents] distinguishes sequential workflows, independent parallel sections and dynamic orchestrator-workers; it recommends adding complexity only when needed. | Use sequential stages for dependent diagnosis, and workers only where their work can actually be separated. | More agents, voting or repeated review are not automatically better, nor authorization for an unrequested routing policy. |
| [Anthropic's multiagent research account][multiagent] calls for explicit objectives, output formats, tool guidance and boundaries. It also reports coordination overhead and says heavily dependent work is a poor fit. | Give each worker a self-contained assignment and accountable coverage; keep tightly coupled investigation together. | Its internal research results are not coding benchmarks. They also change model mix and effort, so they cannot predict our same-model gains. Its effort quotas are not adopted. |
| [Effective context engineering][context] describes reference-based retrieval, structured notes and focused subagents, and warns that aggressive compaction can lose important information. | Preserve source references and retrieval access; hand off useful conclusions with provenance rather than a giant transcript or an irrecoverable summary. | No justification for silently clipping bodies, patches, outputs or handoffs. Compaction is a separately declared experimental variable, not a hidden default change. |
| [SWE-bench's evaluation guide][evaluation] separates completed executions, resolved tasks and infrastructure failures, retaining commands, logs and patches. | Report schema acceptance, diagnostic correctness, test results and execution failures independently. | A successful process or valid JSON does not prove a correct review or repair. Its patch-resolution metric is not a review-quality metric. |

## 2. What our runs actually establish

The local comparison and trace are retained at
`.local-inference/subset-retry-comparison.md` and
`.local-inference/trace-pr482/REPORT.md`. These are operator-local, ignored
artifacts, not files included in a fresh clone. Their
report identifiers below allow the observations to be reconciled with the
original records; do not publish raw transcripts or credentials with this note.

| Observation | Supported conclusion | Unsupported conclusion |
|---|---|---|
| Eight unchanged historical cases: final acceptance improved from 6/8 to 8/8; known review defects stayed 0/3; triage matches stayed 2/4. | Completion improved on this selected diagnostic subset; scored judgments did not. | A general capability improvement, a statistical result, or a controlled model comparison. |
| Reference input reduced the previously oversized review's initial prompt from 592545 to 16692 characters while retaining repository access. | That assembly avoided the initial inline expansion. | Less initial text guarantees correct review or prevents later context growth. |
| `pr-482` used a nonexistent instructed tool and ineffective glob patterns, then eventually read the complete relevant test and helper. Visible final JSON and adapter result both had no findings. | Tool direction was wrong; this particular miss was not a finding lost by final-answer extraction or missing critical source alone. | The trace reveals the model's internal reason for missing the counterexample. Private reasoning was not retained. |
| Corrected tool/navigation guidance alone still produced no findings. | The confirmed navigation correction was insufficient for this case. | Accurate tools are irrelevant, or repository navigation is fully solved. |
| Actual base/head functions, with injected transient filesystem errors, recovered before the change and threw afterward. Persistent and unrelated-error controls still surfaced errors. | The removed outer recovery changes behavior for a permitted error outcome. | A native Windows race was reproduced, or its real-world frequency was measured. |
| With those recorded observations supplied, a fresh second attempt found the defect. The first attempt failed schema validation despite repair. | An evidence-assisted diagnostic found the expected defect; schema failure remains part of its cost and reliability. | Blind benchmark recall improved, first-pass success, or proof that self-directed investigation will generate the same evidence. |

Replay report identifiers:

- Eight-case baseline: `report-2026-11-30T18-43-27-409Z.json`.
- Eight-case retry: `report-2026-12-01T15-49-04-075Z.json`.
- Original one-case trace: `report-2026-12-01T17-57-03-918Z.json`.
- Navigation-only: `report-2026-12-01T18-39-44-643Z.json`.
- Evidence-assisted: `report-2026-12-01T18-49-36-402Z.json`.

The broker's automatic alias did not prove identical underlying model routing.
Do not make model-specific causal claims from these runs. Similar scores from
different models likewise do not, on their own, prove that their common inputs
are the sole bottleneck.

## 3. Apply the method at each existing seam

| Role | Already present in the inspected working tree | Remaining recommendation, not implemented here |
|---|---|---|
| Triage | [Prompt](../../packages/warden/src/triage/slice.ts) separates claims, evidence and inference, asks for decision-relevant missing information, and permits repository investigation when context is supplied. Inability to run a read-only reproduction is not blamed on the reporter. | Preserve a structured diagnostic handoff: symptom, relevant revision/environment, cited facts, candidate causes, distinguishing checks and unresolved information. Keep outcome questions separate from unrelated repository defects. |
| Bug-test session | [Implement prompt](../../packages/warden/src/implement/slice.ts) asks for behavior-focused reproduction and competing causes. Test-only changes precede frozen-test execution on base. | Validate that the failing assertion describes the reported symptom, not merely an import/setup failure. Capture the diagnostic result as a handoff, not only prose requested inside short result fields. |
| Trusted executor | [Executor](../../packages/warden/src/verify/executor.ts) records commands, revision, exit, duration, output hash and captured tail. | For investigator probes, bind the observations to the exact probe bytes, fixture, revisions and environment. Distinguish probe rejection, execution failure, inconclusive result and a reproduced behavior difference. |
| Fix session | The first [fix handoff](../../packages/warden/src/implement/slice.ts) now includes the failing-base command, revision, exit and captured output tail. Frozen tests remain protected, and disputes have a separate exit. Later failed checks also produce feedback. | Explicitly pass the test session's useful factual conclusions and unresolved diagnostic questions with provenance. Its output summary/interpretation is not currently forwarded as a diagnostic packet. Do not pass private reasoning or the whole transcript. |
| Review | [Review method](../../packages/warden/src/review/rules.ts) asks for affected contracts, inputs, callers, callees, error paths and tests. The corrected tools remain read-only. | Separate investigation/probe proposals from final findings. A fresh reviewer should assess original source plus executor observations, including evidence against a suspected defect. A finding need not have executable proof when a concrete source-grounded counterexample suffices. |
| Rework | [Rework](../../packages/warden/src/implement/rework.ts) treats findings as claims to verify, requests causal scenarios and preserves the freeze. | Give rework the relevant original evidence, counterevidence and executor failure records; record why a finding was fixed, disputed or remains unverified. It must not infer verification from an earlier agent's confidence. |

The prompt changes are not a structured diagnostic protocol. Asking an agent to
summarize hypotheses does not mean the next session receives them. A digest or
exit code also does not preserve the missing beginning of an output.

### Constraints still present

The recent review replay removed finite client output/prompt/task caps for those
trials; that is not an audit or removal of every constraint in Warden.

- The verified OpenCode 2.4.3 catalog has per-call retrieval defaults/pagination:
  glob/grep default to 100 matches; read pages are capped at 2000 lines/entries.
  Correct retrieval must follow offsets or narrow searches, not interpret an
  incomplete result as absence.
- The executor currently retains a 4000-character tail and a hash of its captured
  stdout followed by stderr. Capture stops accepting additional chunks for each
  stream after approximately 200,000 characters by default; the hash therefore
  does not necessarily cover the complete process output. The extra
  1500-character handoff cut was removed; the capture and tail ceilings were
  not. A hash cannot recover discarded output.
- Implement result schemas still have string/item bounds, takeover input still
  clips abandoned patches at 20000 characters, and the existing verification
  loop defaults to three fix sessions. These were observed, not changed or
  endorsed by this research.
- Existing replay attempts and schema repair, and upstream context/output
  behavior, remain distinct from client generation caps. A `length` finish is
  recorded as such; it must not be presented as unconstrained completion.

Before an implementation/triage handoff trial, inventory the active constraints
and preserve retrievable evidence needed by its recipient. Do not silently add,
remove or tune them to improve a result.

## 4. Chunk by contract and dependency, not by text size

This is a proposed packet/coordination contract, not a schema already enforced by
the runtime. It follows the delegation and retrieval patterns in [multiagent
research][multiagent], [context engineering][context] and [workflow design][agents].

### Every worker receives

1. **Identity and authority:** task/case id, objective, original request, allowed
   effects and exclusions, exact base/head or issue-time revision, policy version.
2. **Its boundary:** the behavior/contract it owns, inputs, outputs, acceptance
   condition, upstream dependencies and the agent responsible for integration.
3. **Relevant context:** complete local changes for that boundary, enclosing
   behavior, directly relevant callers/callees/tests/docs, dependency versions,
   reproduction information and available executor observations.
4. **Shared contracts:** common types, error/lifecycle semantics, invariants and
   approved requirements. These are shared across affected packets, not split so
   that no worker sees both sides of an interaction.
5. **Retrieval and expansion:** source paths/ranges at immutable revisions,
   actual tool schemas/examples, pagination behavior and a way to request more
   context or report that the boundary is wrong.
6. **Return contract:** observations with citations, hypotheses/counterexamples,
   proposed discriminating checks, counterevidence, uncertainty, inspected scope
   and unresolved dependencies. Concise public explanations, not private reasoning.

An evidence record identifies its producer, source revision/path or check id,
exact probe/fixture digest when applicable, command/arguments, environment,
status/exit, observations, limitations and retrievable artifact reference.
Executor observations and model-proposed assertions have different provenance;
one never becomes the other through summarization.

### Coordinator responsibilities

- Maintain a coverage ledger for changed behavior and affected contracts:
  assigned, investigated, blocked or unresolved, with evidence references.
  "Assigned" is not "covered"; an empty worker result is not proof of cleanliness.
- Parallelize independent boundaries only. Keep a single causal chain together;
  sequence a consumer after a producer when the contract is not established yet.
- Let a worker expand a boundary with a recorded reason. If evidence crosses
  assignments, reconcile shared assumptions or merge the investigation rather
  than forcing both agents to operate with knowingly incomplete context.
- Deduplicate by the causal defect, not just path/line. Keep contradictory
  observations and send them to synthesis; do not resolve truth by majority vote.
- Give a final integrator the original change, shared contracts, coverage gaps,
  worker evidence and full retrieval access. It checks cross-boundary behavior,
  rather than merely concatenating worker summaries.
- For later editing workers, isolate workspaces, declare conflicting write
  ownership and verify the assembled result. Passing each worker's checks alone
  does not prove integration.
- Persist accepted stage results and failure status for recovery. A "running"
  status without completed work is not progress; a blocked/stalled stage must be
  surfaced. No arbitrary stall timeout or automatic restart quota is selected here.

For the traced cleanup regression, the changed teardown, cleanup helper, retry
contract and relevant test belong in one investigation. Separate workers for
"the changed file" and "the helper" would recreate the context problem.

## 5. Proposed experiment sequence

### Progress: evaluator canaries

On 2026-12-03, an executable handoff seam was added for the
investigator-to-reviewer experiment. A source-only investigation remains
source-only and explicitly records `probesExecuted: false`. Only a
separate operator-vetted probe specification can enter the trusted executor;
it runs against the named base and head and returns executor-owned
base/head observations, digests, exits and limitations. The review prompt
also has an opt-in typed evidence slot, so a fresh reviewer receives
executor results separately from model hypotheses. The opt-in
[paired review command](../replay-reference.md#paired-investigation-handoff)
now freezes a declared A/B/C schedule, runs operator-vetted checks and retains
per-arm prompts and results. Its output remains a diagnostic, not proof of
semantic correctness. A real-model A/B/C development comparison has been run;
independent adjudication remains outstanding.

The evaluator now runs the four [ADR 0027](../adr/0027-replay-cases-are-validated.md)
checks through the same review-location and triage scorers as model output.
It reports every check and excluded case, blocks qualification for rejected
critical cases or unverified named revisions, and keeps stopped cases in the
correctness denominators. Older reports without validation evidence do not
qualify in status. Focused scripted-model and clone tests exercise the
implementation; these are not real-model trials or semantic adjudication.
The Warden suite passed 390 tests after the fixture and investigation changes;
the fixture is also independently rebuilt and exercised by the test suite.
Structural validation rejects malformed citation ranges and unsafe case IDs
before execution, including when a split is requested.

The planned initial development comparison uses three repetitions per case and
arm, selected as a diagnostic pilot, not a statistical power claim. Freeze the
schedule, cases and configuration before execution, then assess uncertainty and
the number of cases needed before any untouched holdout. Public cases and
original synthetic controls are permitted; a verifiably fixed model is preferred.
If only an automatically routed broker alias is available, label results as
system-level rather than claiming the same underlying model.

An original synthetic development fixture now supplies a revision-bound
cross-file retry regression, a clean documentation change and two issue
controls. Its own tests pass on the base, fail on the regression and pass on
the clean revision. Its expected behavior and tests have the same author, so
these checks are not independent semantic adjudication; it is not a holdout.
Generation, no-overwrite behavior and replay validation are described in the
[replay reference](../replay-reference.md). A fresh public/original-synthetic
holdout and independently adjudicated historical inputs remain open work.

A public-input feasibility check queried GitHub's issue edit-history metadata
for development candidate `issue-4869`: the response reported zero body edits.
That is only one part of reconstruction, not a frozen case or proof of historical
context. Issue-time comments, repository revision, labels and expected outcome
still need provenance and adjudication. Candidates whose history cannot be
established must remain unresolved rather than being silently filled from the
current issue.

The first opt-in handoff building block is implemented: a source-only
investigator receives a head snapshot and change data, but not the case
expectation. It saves the initial prompt, each structured attempt and an
accepted packet whose proposed probes are explicitly unexecuted. The runner
has only read, glob and grep tools; it cannot run those probes. Focused
scripted-runner tests cover label separation, retries, preflight failure and
revision requirements. Its opt-in OpenCode trace retains submitted prompts,
including repairs, and snapshots of harness-visible messages; it is not raw
provider traffic and can be incomplete after transport failure. At that point
this was not yet an A/B/C experiment: probe vetting, paired reviewers and a
trial schedule had not been implemented. The configured local model endpoint
was unreachable in a readiness check on 2026-12-02; no alternative was
silently substituted.

### Interrupted historical diagnostic: 2026-12-02

A frozen eight-case development selection was attempted against the Engage AI
automatic broker alias. The initial validator rejected two issues because their
expected kind accepted every schema kind, although their `needs-info` outcome
still discriminated. This was an evaluator defect, not evidence that the cases
had no useful signal. After the owner stopped the long-running trial, the canary
was corrected to allow an unscored facet while rejecting an expectation that
accepts all values in both facets. All eight now pass the structural canaries;
that does **not** adjudicate the historical labels or reconstruct missing
issue-time context.

The interrupted first repetition completed four reviews: `pr-482` missed its
expected location; `pr-585` matched its expected location and returned two
findings; `pr-5363` missed its expected location after three sessions; and the
clean `pr-1546` returned no findings. The remaining cases did not complete and
there is no complete report or repeated-trial result. Location matches are
provisional pending causal review. The captured transport recorded 143 requests
with repository tools and no finite client output cap, 140 completed streams,
one generic upstream HTTP 400 and one context-length HTTP 400. A `length`
finish also occurred. The owner stopped the run while it was in progress;
these upstream restrictions and interruption must not be described as fully
unconstrained completion. Private progress and transport records are retained
separately from this note.

### Real-model synthetic baseline: 2026-12-02

The operator requested a real Engage AI trial. After a successful broker
preflight, three declared repetitions ran the four original synthetic
development cases, using neutral case IDs, reference file input, repository
snapshots, a configured 128000-token context window and compaction off. This
was the current reviewer/triage baseline, not the investigator handoff. The
frozen set digest was
`8d4037158411a5e5b53afd30d07ad87ff334080576f0bd952e5b104e6bf7fa78`.
The private schedule and complete reports are retained locally.

| Case | Results across three repetitions |
|---|---|
| Cross-file retry regression | 3/3 expected-location matches. Each finding correctly described the removed `TEMP` retry and its consequence. |
| Clean documentation control | 3/3 accepted with no findings. |
| Explicit transient-failure issue | 3/3 matched `bug` / `likely-bug`. |
| Vague issue | 0/3 matched the recorded `question` / `needs-info` pair. Two returned `bug` / `needs-info`; one returned `other` / `not-actionable`. The distinction between a vague bug report and a question needs independent adjudication; these mismatches do not by themselves establish three incorrect decisions. |

All 12 case runs were accepted in their first session. The report does not
separately record whether the harness used its internal schema-repair round.
Across the three broker runs, 77 requests retained the required repository
tools, none carried a finite client output cap, all 77 streams completed and
no upstream transport errors were recorded. One response-model label appeared,
but that label does not prove a fixed underlying model behind the automatic
alias.

These are repeated observations of four development cases, not twelve
independent cases, a holdout, an endpoint qualification or evidence that the
handoff workflow improved performance. The fixture and its expected behavior
were authored together. In one vague-issue response, the model mentioned a
possible retry-related cause without evidence that it explained the report;
the record preserves that uncertainty rather than treating it as a reproduced
bug.

#### Evaluation and immediate adjustments

The vague-case reference conflicted with the rule in force for this run: that
rule classified a bare "it does not work" report as `not-actionable`, whereas
the fixture expected `needs-info`. The first run's outcome followed that
rule; the other two requested more information. On 2026-12-02 the owner chose
`needs-info` for such reports. The [triage rule](../../packages/warden/src/triage/rules.ts)
and newly generated fixture now reflect that decision; the fixture accepts
all schema kinds because the owner decided the outcome, not the kind. This is a
new policy and a versioned expectation, not a retroactive
claim that the first run disobeyed the old rule. Original outputs and labels
remain unchanged.

The retry finding is causally consistent with the removed source and existing
test, but the small patch and test name make it an easy control, not evidence
that the reviewer can reliably trace subtle cross-file failures. Severity also
varied: one run said `major`, two said `blocker`. The review result schema
provides severity labels, but the review prompt does not define a severity
rubric. Evaluate and agree a rubric before treating either label as correct.

Prioritize another real-model diagnostic over expanding scaffolding alone:

1. Apply the owner's vague-control decision without changing the original run;
   separately report outcome and kind agreement.
2. Repeat a frozen selection of historical development cases, including
   `pr-482`, through the same broker settings. Preserve label and historical
   context limitations, inspect findings causally, and do not treat these
   previously seen cases as a holdout.
3. Add independently adjudicated harder controls and clean code changes,
   including cases without a conveniently named regression test. Freeze a
   separate untouched holdout only after development choices are settled.
4. Finish the paired source-only/executor handoff and compare A/B/C with the
   same investigation packet for B and C. Capture repairs, failures and probe
   observations; measure cost and latency alongside quality. Defer
   multi-investigator decomposition until this comparison warrants it.

### Real-model historical A/B/C development trial: 2026-12-03

A declared schedule used two previously examined public cases, `pr-482` and
`pr-1546`, in that order. Each used three counterbalanced A/B/C blocks in
the order A,B,C,B,C,A,C,A,B. A was the corrected read-only reviewer; B received
one source-only investigation; C received the identical investigation and
operator-vetted executor observations. The same investigator packet was reused
across repetitions. The historical expectations were not included in the
reviewer prompts. This is development work, not an untouched holdout.

Preflight passed with Seatbelt containment and OpenCode 2.4.3. The controlled
Engage AI broker used its automatic alias, so the underlying model identity is
not established. Review used reference input, read/glob/grep tools, a
configured 128000-token context, compaction off, no finite client output,
prompt, tool, turn or wall-time caps, the existing three attempts and one
schema-repair round. Upstream limits can still apply.

| Case and outcome | A | B | C |
|---|---:|---:|---:|
| `pr-482`: expected-location matches | 0/3 | 0/3 | 0/3 |
| `pr-1546`: accepted with no findings | 3/3 | 3/3 | 3/3 |

All 18 arms eventually produced schema-accepted empty reviews. Seventeen
accepted in the first attempt; one `pr-482` A arm required a second session
after an invalid response and unsuccessful repair. On `pr-482`, A/B/C used
4/3/3 sessions and 92/10/13 recorded tool calls, respectively, and their
aggregate arm wall times were 456/32/33 seconds. On `pr-1546`, each arm used
three sessions and three recorded tool calls, with aggregate arm wall times
22/26/25 seconds. These timings exclude investigator and probe preparation,
are noisy observations of this small trial and are not cost estimates. A
`pr-482` A session reported a 16384-token output maximum. Transport recorded
one `length` finish during that trial, no broker errors, and no finite client
output cap; the provider's limit cannot be inferred from that alone.

For `pr-482`, the vetted fault-injection probe exercised frozen cleanup and
teardown source with `rmSync` mocked and the outer sleep suppressed. A transient
`EBUSY` was recovered on base call two but surfaced on head call one; persistent
`EBUSY` and unrelated `EACCES` still surfaced, and the no-error case passed.
This demonstrates a changed recovery path, not native retry behavior or the
frequency of real Windows locks. Every C prompt contained the base/head
observations and output tails. Thus the original missing-prompt-handoff bug
does not explain this trial's miss. The source-only investigator asserted that
the removed outer retry was redundant; that assertion conflicts with the
fault-injection observation under the probe's assumptions. Its effect on the
reviewer is unknown.

For `pr-1546`, a vetted probe of frozen `walk()` source included regular,
valid-symlink and broken-symlink paths on base, but only the regular path on
head; both checks exited zero. The intended valid-symlink policy remains
unresolved, so the empty reviews are not an independently verified
true-negative rate. Check exit status alone is not semantic proof. The
executor records captured-output hashes and tails, which can be incomplete;
checks share a writable snapshot per revision.

These results show no improvement from the original handoff on these two
development cases, not a general accuracy estimate. In the earlier historical
run, the `pr-585` location overlap concerned delimiter/normalization handling,
not the expected missing `gate_status` producer; it is not a confirmed
detection of that causal defect. Do not equate any other hunk overlap with
causal correctness without adjudication.

#### Post-hoc evidence-first diagnostic

After inspecting those misses, a separate frozen development schedule tested
whether making observations more prominent might help. For each of the same
two cases, it ran B,C,C,B,B,C using the original investigator packet and
operator-vetted probes. B kept the source-only handoff. C added a concise
executor-observation summary before the complete original handoff and asked
the reviewer to compare contradictions; it retained the full command,
arguments, observations and limitations. The variant changed both presentation
and instruction, so it cannot isolate either effect. Probe commands were
rerun; the earlier C arms are a non-concurrent descriptive comparison, not a
controlled baseline.

All 12 follow-up arms were accepted on their first attempt and returned no
findings. For `pr-482`, both B and the evidence-first C again had 0/3
expected-location matches; for `pr-1546`, both returned 3/3 empty reviews,
with the clean label still unresolved. The six C prompts contained the new
summary. B/C respectively used 15/14 tool calls and 36/39 aggregate arm
seconds for `pr-482`, and 3/3 calls and 28/26 seconds for `pr-1546`, excluding
preparation. All 47 provider streams completed, with no broker errors or
finite client output caps recorded.

This variant did not improve the observed result and has not been promoted.
The trial records include the declared schedule, exact prompts, outputs and a
patch for the tested presentation. The evidence does not establish why the
reviewer missed the regression or whether a conflicting investigator assertion
caused the miss. Independently adjudicated cases and an untouched holdout are
still needed before making a broader claim.

### Preconditions: make the comparison interpretable

- Keep `pr-482` as development/debug evidence only. It has been inspected and
  cannot become an untouched holdout again. Preserve its original miss reports.
- Curate unseen public/original-synthetic defects and clean controls, including
  cross-file contracts, error recovery and a plausible but disproven suspicion.
  Verify expected behavior independently and freeze inputs/expectations before
  running. Record adjudication separately; do not relabel after seeing scores.
- Reconstruct issue-time bodies, comments, policy and repository revisions for
  triage comparisons. `wontfix` does not mean "not actionable"; absent later
  regression reports do not prove a PR clean. Unresolved labels remain unresolved.
- Retain the [ADR 0027](../adr/0027-replay-cases-are-validated.md) scorer canaries,
  plus semantic checks that the reference defect is real and the input is enough.
  Shape validation alone cannot establish either.
- Record model and harness versions, actual routing identity where available,
  sampling, tools, context/compaction, file-input mode, source/packet/evidence
  digests and all retry/repair settings. Keep the confirmed 128000 context setting,
  reference access and compaction off for continuity unless a separate experiment
  explicitly changes one.
- Preserve the current no-finite-client-cap setup for the review comparison; do
  not introduce experimental token, prompt, tool, turn or wall-time ceilings.
  Measured cost is an outcome, not a new stopping rule. Report upstream limits
  separately. Unknown routing means a system-level trial, not a same-model claim.

### E1: does generated execution evidence help?

| Arm | Workflow | Purpose |
|---|---|---|
| A | Current corrected read-only reviewer | Baseline after known tool-contract fixes. |
| B | Source-only investigator -> fresh reviewer, with the investigator's evidence packet | Control for an extra context/session and investigation handoff without probe execution. |
| C | The same investigation packet -> vetted executor probes -> fresh reviewer | Compare with B to isolate adding actual execution observations. |

The investigator gets no expected locations, golden findings, later fix or known
fault-injection recipe. It must derive discriminating scenarios from the original
change and dependencies, including observations that could disprove a bug.
For each paired B/C trial, reuse the exact investigator packet: B receives its
proposals explicitly marked **not executed**, while C also receives the executor's
actual results. This avoids changing the investigation at the same time as the
evidence. The investigator may conclude no probe is useful; record that too.

Before execution, a trusted operator vets probe scope for this first local
experiment. Repository/probe code executes only in the established containment,
without credentials or unapproved network access; model-proposed commands are
never executed merely because they appear in a packet. Keep the review session
read-only and do not run untrusted fork code outside that authority boundary.

Freeze a declared repeated-trial schedule before running and retain every
attempt, including schema failures and negative results. Apply the existing
task-attempt/repair policy explicitly across stages; do not silently multiply
retries per worker or retry until a known answer appears. The number of cases
and repetitions must be recorded before launch, not invented here as a
performance cap. Randomize/counterbalance arm order, and report first-attempt
and eventual outcomes separately.

### E2: does dependency-aware decomposition add value?

Only after E1, compare C's single investigator with dependency-aware investigators
on changes that actually contain separable boundaries. Keep the final evidence
format, executor, reviewer and selected model/configuration unchanged. Record the
additional sessions/effort and integration behavior. Small, continuous traces
remain a single investigation.

This measures a workflow tradeoff, not a pure parallelism effect at equal compute:
worker count and total effort can change. If it helps, compare sequential versus
parallel scheduling of the same frozen assignments separately. Do not claim that
arbitrary chunking is effective because an evidence-assisted session succeeded.

### E3: faithfully implement the working command workflows in OpenCode

The next comparison is not another prompt-arm variation. It ports the pinned
[`triage-review`](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer/blob/e0ebc12a512b271a8c819b213879dfb05bff7e87/commands/triage-review.md),
[`bug-fixer`](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer/blob/e0ebc12a512b271a8c819b213879dfb05bff7e87/commands/bug-fixer.md)
and
[`review-open-prs`](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer/blob/e0ebc12a512b271a8c819b213879dfb05bff7e87/commands/review-open-prs.md)
workflow instructions into OpenCode-native sessions, artifacts and Warden
executor calls. Preserve each
workflow's stage order, role separation, decision gates, evidence handoffs and
terminal outcomes. Replace only runtime-specific mechanisms (Claude commands,
skills, hooks and subagents) with OpenCode/Warden equivalents; do not omit a
directed step just because the runtime differs.

Keep the three workflows as separate evaluation tracks:

| Workflow | Ported stages that must remain observable | Evaluation boundary |
|---|---|---|
| [`triage-review`](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer/blob/e0ebc12a512b271a8c819b213879dfb05bff7e87/commands/triage-review.md) | Intake the full issue conversation; adjudicate duplicates; classify; route defects through evidence-backed diagnosis and a behavioral agent brief; route enhancements through prior-denial/shipped-behavior checks; route feature requests through integration-cost and blast-radius review; preserve the maintainer decision point. | Issue cases only. Save the diagnosis/report and proposed disposition; do not write labels, comments or tracker state. |
| [`bug-fixer`](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer/blob/e0ebc12a512b271a8c819b213879dfb05bff7e87/commands/bug-fixer.md) | Confirmed defect only; diagnosis before edits; failing-first test; freeze the accepted test set; implement/rework against observed results; run contained verification; perform the two independent review passes; produce ship-readiness evidence. | Repair cases only. Run repository code in the trusted executor. Stop at a saved publish/CI/merge handoff; do not push, open a PR or merge during evaluation. |
| [`review-open-prs`](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer/blob/e0ebc12a512b271a8c819b213879dfb05bff7e87/commands/review-open-prs.md) | One PR per fresh workflow run; use the head-keyed ledger to choose full versus delta review; read follow-ups and relevant conversation; run the independent code, security and adversarial passes plus deterministic and repository-standard checks; take one CI snapshot; synthesize findings and update the local ledger. | PR cases only. Save the proposed verdict and ledger locally; do not post a review, change labels, release CI or merge. |

These are faithful workflow implementations with a deliberately closed external
write boundary, not executions of Claude Code itself. Every suppressed remote
action must be represented as pending/blocked in the saved outcome, never as
completed. Each stage records its input revision, prompt, role, tool/session
attempts, output, runner/model route identity and handoff provenance. External
issue, PR and source text remains untrusted data. Do not provide later fixes,
expected locations or adjudication notes to model-visible stages.

Compare the existing Warden slice with the corresponding workflow port on the
same frozen cases, keeping issue triage, defect repair and PR review denominators
separate. Reconstruct original PR bodies and available discussion at the case's
cutoff revision. Require independent causal adjudication for findings; a
same-hunk/location overlap is supporting evidence only, not a detected defect.
For repair, a timed-out or missing baseline result is inconclusive, not proof
that a regression reproduces. Freeze the complete schedule and configuration
before the next Engage AI run, label previously seen cases as development
diagnostics, and do not claim qualification from them.

### Outcomes and promotion

Report per case and arm:

- accepted/schema-failed/transport-failed/context-failed outcomes;
- workflow-stage completion, blocked/suppressed terminal steps and handoff losses;
- verified defect recall and adjudicated finding precision, each with its
  denominator, plus clean-control false findings and unresolved new findings;
- source-grounded versus executor-reproduced findings, incorrect reproduction
  claims, rejected/failed/inconclusive probes and contradictions left unresolved;
- first-attempt and eventual correctness, repairs/retries, context growth,
  available token usage, tool calls, probe count and wall time;
- coverage gaps, missed cross-boundary defects, duplicate work and handoff losses;
- for later repair trials: exact symptom fails-before/passes-after, frozen-test
  integrity, regression checks and executor-owned verification.

Do not remove failed cases from headline correctness totals to make an arm look
better; show a separate error breakdown. Scorer location matches are provisional
defect matches until their causal claim is adjudicated, not semantic proof.

Treat E1 as a development diagnostic. Promote nothing from one recovered case.
Only a consistent gain across declared repeated trials, with clean controls and
false findings shown, justifies an untouched holdout comparison and owner review
of cost/risk. No new numeric accuracy or budget threshold is invented here.
Existing activation gates stay unchanged, and the broker trial cannot qualify
an endpoint.

## 6. Implementation order and relationship to the plans

1. **Implement the workflow ports:** map the pinned command stages into
   OpenCode-native triage, repair and per-PR review flows. Keep their cases,
   stage records and outcome denominators separate; block remote writes at the
   evaluation boundary.
2. **Close evidence and scoring gaps:** preserve original PR/issue context with
   provenance, make timeout/missing execution results inconclusive, and keep
   location-only overlap out of causal correctness totals. Retain the existing
   investigator packets, executor observations and fresh-reviewer inputs.
3. **Freeze and run the workflow comparison:** independently adjudicate harder
   cases and clean controls, freeze the full schedule/configuration, then run
   the applicable tracks through Engage AI. The previous A/B/C development
   diagnostics do not establish a quality gain. Start without a general worker
   scheduler.
4. **Only if a separate decomposition experiment supports it:** add
   dependency/coverage-aware workers and cross-boundary synthesis. Do not add a
   framework merely to launch sessions.

This builds on the frozen-test and executor separation in
[ADR 0014](../adr/0014-frozen-acceptance-tests.md) and
[ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md);
it does not weaken them. The same-model fresh-session control is consistent
with the MVP approach recorded in
[ADR 0021](../adr/0021-cross-family-review-panel.md), not an implementation of its
later optional cross-family panel.

Dependency-aware task packets are not the competing fix candidates proposed in
[ADR 0025](../adr/0025-several-candidates-chosen-by-evidence.md). They are also not
a choice among the graph options in
[ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md): code
intelligence may supply relationships, but retrieval does not establish a
diagnosis or authorize execution.

No new runtime configuration default or activation is selected by this update.
The paired real-model development trial is implemented; general multiagent
scheduling remains unimplemented.

## Sources

All web sources below were retrieved directly on 2026-12-01. Vendor engineering
reports describe their own systems; transfer to Warden is a hypothesis.

[magazine]: https://perplexityaimagazine.com/ai-tools/how-to-debug-code-with-ai/
[ibm]: https://www.ibm.com/think/topics/ai-debugging
[chatdbg]: https://github.com/plasma-umass/ChatDBG
[aci]: https://swe-agent.com/latest/background/aci/
[agents]: https://www.anthropic.com/research/building-effective-agents
[multiagent]: https://www.anthropic.com/research/multi-agent-research-system
[context]: https://www.anthropic.com/research/effective-context-engineering-for-ai-agents
[evaluation]: https://www.swebench.com/SWE-bench/guides/evaluation/

- [Requested debugging article][magazine] and [IBM overview][ibm].
- [ChatDBG project documentation][chatdbg].
- [SWE-agent's agent-computer interface][aci].
- [Building effective agents][agents].
- [How Anthropic built its multiagent research system][multiagent].
- [Effective context engineering][context].
- [SWE-bench evaluation guide][evaluation].
