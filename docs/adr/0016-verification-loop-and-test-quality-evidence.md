# A bounded verification loop owned by the orchestrator, and evidence that the tests guard behavior

- **Status:** Accepted by @trek-e on 2026-11-27 ("Accept, in that order"), proposed 2026-11-25. Build order, decided with it: 0014 (frozen tests), then 0016 (verification loop), then 0015 (contract review). This ADR is built second. The owner rulings below were made before acceptance and stand.
- **Date:** 2026-11-25
- **Decided by:** @trek-e (rulings 2026-11-25 and 2026-11-27; accepted 2026-11-27)
- **Research:** [Review the tests, not the diff](../research/TESTS-OVER-CODE-REVIEW.md); [Closing the Agentic Loop](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md)

## Context

**Implementation update:** the first fix session receives the executor's
failing-base output; later fix sessions receive failing-candidate output
through the same handoff. Since PR #229 (2026-12-05, owner ruling 2026-11-29)
neither the earlier 1,500-character cut nor the executor's 4,000-character tail
remains, and `verification.loopTurns` has no default (see Update 2026-12-09). Neither a failure exit nor a model's explanation alone proves
that a test reproduces the reported behavior.

Practitioners agree that letting an agent verify its own work is the biggest single improvement (Boris Cherny estimates 2-3x; Simon Willison: deliver code you have proven to work). Today Implement runs one session, then the executor judges once: a red result ends the attempt. Rework is the only retry, and each round is a full cycle.

A loop has a known failure mode. On ImpossibleBench, more feedback rounds raised cheating from 33% to 38%: the more an agent is pushed toward green, the more it bends the tests. The loop is safe only when the tests are frozen (ADR 0014).

Green also is not enough. Coverage is a poor proxy for catching bugs: one LLM-written suite with full line and branch coverage killed 4% of planted mutants (a single example; average plain-LLM scores were about 70-78%). Hardcoding passes example tests; properties make it pointless. Holdout tests help a little, not much: on EvilGenie they added minimal detection because "good enough" heuristic solutions pass both sets.

Claude Code's Stop hook is the article's mechanism, but it is not a hard gate (a hook that cannot start lets the session end; eight consecutive blocks end the turn anyway), and OpenCode has no blocking equivalent. Warden is harness-agnostic (ADR 0006), so the loop belongs in the orchestrator.

## Decision

- **Verify-and-continue loop.** Inside one Implement or Rework attempt, after the fix session reports done, the executor runs the trusted checks. If they fail, the orchestrator resumes the same session (or starts a fresh one with the same frozen inputs, as the harness allows) with the executor's own failure output, bounded by any configured number of turns (`verification.loopTurns`; the original default of 3 was removed under the owner's 2026-11-29 ruling, see Update 2026-12-09) and the task's measured budgets. The session never decides it is finished; the executor does.
  - The frozen-test digest check (ADR 0014) runs on every turn. A modification ends the attempt immediately.
  - Loop turns are not rework cycles and not retries; they are part of one attempt and recorded as such. An attempt that exhausts its turns ends `insufficient-evidence` with the last executor result.
  - No turn waits for GitHub CI or a human (PRD §9).
- **Test-quality evidence.** The executor adds three kinds of evidence, each language-pluggable and reported as unsupported where no tool exists for the repository's language (unsupported never counts as a pass):
  1. **Mutation score on changed code.** Run a mutation tool (Stryker for JavaScript/TypeScript) scoped to the files and line ranges the change touches, against the frozen tests plus existing tests. Every surviving mutant on a changed line is identified (file, line, mutation) and fails the check; the PR cannot merge until the tests catch it (owner ruling below). The score is recorded but is not the gate. Mutation runs inside the execution boundary on the candidate only.
  2. **Property-based tests for pure logic.** The test session is told to prefer properties (for example with fast-check) over a few examples where the code under test is a pure function, and to state an oracle or a metamorphic relation, not only range checks. Properties are encouraged, not required; their presence is reported.
  3. **Hidden acceptance checks (pilot).** For an approved feature, a separate holdout session writes a few acceptance checks. It gets the same inputs as the test session (the issue or approved spec and the base code) and never the coding session's context, reasoning or transcript; it checks whether the spec was met, not what the coding session did. A maintainer may add checks of their own. The checks live outside the repository, in the protected operator store. The executor runs them on the candidate; no session, prompt packet, PR body or comment ever sees their content, only pass or fail per check id. The operator store is outside every session's deny-by-default Seatbelt profile, so a session cannot read it. They start as a pilot and become a gate only on the evidence below. Holdouts are one layer, not the wall.
- **Quiet escapes, expanded.** Gate-weakening detection (PRD §7, `verify/executor.ts`) adds: focused tests (`.only`, `fit`, `fdescribe`), widened numeric tolerances and raised timeouts or retry counts in tests, regenerated or bulk-updated snapshot files, changes to test-runner include/exclude or mutation configuration, and test files moved out of `verification.testPaths`. Where a repository uses ESLint with `@vitest/eslint-plugin`, Warden's starter config recommends `no-disabled-tests`, `no-focused-tests` and `expect-expect` as ordinary lint rules.
- **Show the proof.** Factory PR descriptions show, from the executor record and never from model prose: each check's command line, exit status and a bounded output tail; the fail-on-base result for frozen tests; the mutation score and survivors; holdout pass/fail by id.

## Proposed follow-up (2026-12-04): test cleanup

The [Dodds talk](../research/TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md) suggests distinguishing temporary verification from durable regression coverage. Consider a separate, maintainer-gated cleanup review; absence assertions can guard important behavior and must not be removed merely because they are negative. Any cleanup must preserve the existing frozen-test and pre-existing-test protections. This is a proposal, not an accepted change.

## Update (2026-12-09): no default turn limit, and each turn says where it stands

- Under the owner's ruling of 2026-11-29 ("i want every limit removed that isn't measured") the code has no default for `verification.loopTurns` (`implement/slice.ts`: `c.loopTurns ?? Infinity`). The loop ends when the checks pass, a frozen test is modified, the session disputes a test, the [loop monitor](../../packages/warden/src/implement/loop-monitor.ts) sees repeated state that raising the effort cannot address (it then stops for an owner decision), or a budget that is set runs out. A turn limit comes back only as a measured value the owner rules on (PRD §9).
- Each feedback turn tells the session its turn number, the turn limit and wall time used when they are set, along with the executor's failure output ([ADR 0036](0036-sessions-see-their-limits-and-can-report-a-broken-environment.md)). Anthropic's harness guidance (Dec 2026) says to send specific verification failures back, which this loop already does, and to show the model the limits it works under, which it does not yet do. Source: the [unhobbling note](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md).
- The same guidance also says to limit retries and keep hard limits as backstops. That differs from the 2026-11-29 ruling until measured values exist; it is listed in PRD §12 owner decisions, not decided here.

## Owner rulings (2026-11-25, @trek-e)

- **Mutation testing blocks merge:** "if a planted bug survives then it needs to be identified and failed as a check. bugs that aren't detected are just as bad as ones that are."
  - Implementation details, not exceptions: Stryker's `thresholds.break` defaults to null, which never fails a run, so Warden must not rely on the tool's own exit code. The executor reads the mutation report and fails the check on any survivor whose location is a changed line. As Stryker counts them, a timeout counts as detected and a runtime or compile error as invalid; a mutant no test covers ("no coverage") counts as a survivor.
  - An equivalent mutant (one that does not change behavior) can never be killed. Decided 2026-11-27 (@trek-e, "Yes that works"): only the maintainer clears it, with a command that names that one mutant and gives a reason, recorded in the ledger like a dismissed finding. The clearance lapses when that code changes. Warden never marks a mutant equivalent itself, and an inline disable comment counts as weakening.
  - A language with no supported mutation tool is reported as unsupported, never as a pass.
- **Hidden acceptance checks, a pilot:** "if that acutally works shure, if it's made up why would a model with no context know what happened in another context."
  - Answer to the question in the ruling: the holdout session is not meant to know what happened in the coding session. It writes checks from the spec, as an independent reader would, so special-casing that fits the visible tests can fail them.
  - The caveat stands: the holdout session is the same AI system and can share the coding session's misreading of the spec (correlated errors, Kim et al., ICML 2025). On EvilGenie, holdouts added little because "good enough" heuristic solutions passed both sets, and StrongDM's holdout scenarios are scored by a model. A model grading a model never decides a gate here (PRD §11); the executor runs the checks as tests.
  - The pilot runs in shadow and replay (PRD §11). Every holdout failure goes to the maintainer for a verdict: a real defect, or a wrong check.
  - Evidence to promote it to a gate, for the owner to judge: confirmed catches, meaning failures the maintainer agrees are real defects that the frozen tests, the mutation check and review all missed; a false-failure rate (checks judged wrong against the spec) low enough to accept; and the measured cost per item. Decided 2026-11-27 (@trek-e, "Yes that works"): at least 3 confirmed catches and at least 60 pilot runs with no failure the maintainer judges a wrong check. By the rule of three (Hanley and Lippman-Hand, 1983), 0 wrong checks in 60 runs bounds the wrong-check rate below 5% at 95% confidence. Cost per item is still measured and shown. Without confirmed catches the pilot ends and the checks are not added.

## Consequences

- Fewer attempts end on a near-miss; each attempt can take longer. Budgets and `loopTurns` are measured per task before activation.
- Mutation testing is slow. Scoping it to changed lines and running it once per attempt (not per loop turn) keeps it bounded; its wall time is reported with the other budgets.
- Contributor PRs also get the mutation and weakening checks on their changed code. A surviving mutant there fails the check with its location, and the contributor addresses it (Warden is review only on contributor PRs, ADR 0008).
- Some merges that would pass today will wait on stronger tests; the measures in PRD §11 keep that cost visible.
- New `.github/warden.yml` keys: `verification.testPaths`, `verification.loopTurns`, `verification.mutation` (tool and scope; on where a tool exists), `verification.holdouts` (pilot flag; contents stay in the operator store). Schemas and pinned defaults follow ADR 0005.
- What remains for a human or AI reviewer: special-casing that defeats properties and mutants, spec misreadings the maintainer did not catch in the contract, and anything at a boundary (ADR 0015).

## Candidate measurements (2026-12-16): stale proof and unsupported claims in the PR description

Proposed, not applied. Source: [Chin and Chin, "Warning: This Pull Request Contains Graphic Content"](../research/TALK-CHIN-WARNING-THIS-PULL-REQUEST-CONTAINS-GRAPHIC-CONTENT.md), read from the video description and the authors' own pages; the transcript was not obtained. Their figures come from their own benchmark of 61 pull requests with no held-out set, written for paid frontier models, and are not a measurement of Warden.

Two questions Warden could answer from its own records, neither a requirement:

- **Stale proof.** How often does a factory PR description present a check as passing on a head that changed afterwards? The description shows proof from the executor record (PRD §5 Implement); it does not say whether that run covered the final edit. If the rate is not zero, the description would say "passed on an earlier head" and list edits no run saw.
- **Unsupported sentences.** How many sentences in a factory PR body are contradicted by, or not established by, the recorded evidence? A deterministic check would count them before any rule is written.

Both read existing factory PRs and replay records, need no model call, and add no cap, gate or limit.

## Amendment (2026-12-27, proposed): a fresh session as an arm when the loop repeats itself

When the [loop monitor](../../packages/warden/src/implement/loop-monitor.ts) sees the same state again, it raises the effort where it can and otherwise stops for the owner. Replay should test a third answer: a new session with the same frozen tests, the current candidate and the executor's last output, and none of the earlier conversation. In one study a restart with the same number of attempts raised an 8B open model from 72.6% to 82.3% on small functions, while two of nine models did slightly worse when it came early ([research note](../research/AGENT-DESIGN-PATTERNS-GOOGLE.md), point 4). That study started again from the problem statement alone, without the candidate, so its figure is not evidence for this arm as written; replay should also test a restart from the base with the frozen tests only.

- **Arms:** raise the effort (today), restart at the same effort, and restart at the raised effort, all from the same repeated state.
- **Measures:** items that then pass every gate, frozen tests touched, and correct behaviour broken.
- **Unchanged until then:** what the monitor does today. No turn limit is added.

*Correction, 2027-01-01:* the "third answer" above is what the loop already does. Every fix turn is a new session with the frozen tests, the current candidate and the executor's last output (`implement/slice.ts`): at the same effort on an ordinary turn, and at the raised effort after a repeat. What is left to test from this amendment is a restart from the base. The amendment of 2027-01-01 below adds the opposite arm: telling the next turn what was tried.

## Amendment (2026-12-30, proposed): how many tests ran, and complexity as feedback

From the podcast "AI That Works", set against Warden's code ([research note](../research/PODCAST-AI-THAT-WORKS-2026-12-30.md)).

**1. A test result carries its counts.** `CheckResult` holds the exit code and the output. It should also hold how many tests the runner found, ran and skipped, read from the runner's own report, and which of the change's test files ran no test. A runner whose report cannot be read gives "unknown", never zero and never a pass. The counts are shown beside the result. They are not evidence of correctness (PRD §7); they show when a green result rests on nothing. For Warden's own fixes the fail-on-base rule ([ADR 0014](0014-frozen-acceptance-tests.md)) already catches a new test that never runs. The gap is existing suites, contributor pull requests and tests added later in the attempt. Evidence: one agent loop logged "All tests pass ... 2/2" while its project held 364 tests (read, not run).

- **Test:** plant a test file that the runner never picks up. The result must name it.

**2. Complexity of the changed functions, as information inside the loop.** When the checks run, the executor may also return the functions whose complexity the change raised, with the base value beside the new one. A November 2026 study found less tangled code and no loss of correctness from such a list, on Python and stronger models; by our reading its effect on existing projects was small.

- **Arms:** no message, a plain reminder to keep functions simple, and the list. The reminder arm matters, because words alone may do part of the work.
- **Measures:** items that pass every gate, frozen tests touched, findings the maintainer dismisses, and erosion before and after small single-use functions are folded back in.
- **Never a gate, and no threshold.** SlopCodeBench found almost no link between erosion and failing the next step (correlation −0.018). The ruling of 2026-11-24, to measure erosion before widening Implement authority, stands; the chain result proposed in [ADR 0037](0037-replay-builds-past-issues-through-the-real-pipeline.md) would say more about it than the erosion figure does.

## Amendment (2027-01-01, proposed): the next fix turn is told what was already tried

From Sewell on the cost of agent loops, set against Warden's code ([research note](../research/TALK-SEWELL-HIDDEN-COST-OF-AGENT-LOOPS.md), finding 2).

Each fix turn starts with no memory of the turns before it. The prompt asks every session to hand off "the diagnosis, ruled-out causes and remaining uncertainty", and nothing gives that to the next turn. A turn can therefore try a fix that has already failed, and the loop monitor notices only when the whole state comes back.

- **Arms, on the same cases:** no history (today); facts from the executor only, one line for each earlier turn in this attempt with the files it changed and the checks that then failed; and those facts plus the earlier session's own `approach` text, marked as that session's claim (PRD §3).
- **Measures:** items that pass every gate, turns that bring back an earlier state, frozen tests touched, and tokens by kind ([ADR 0018](0018-measured-not-estimated.md), 2027-01-01).
- **Against it:** a history can also hold the next session to a wrong idea, and a clean start is the reason for a new session. That is why it is an arm and not a fix. The evidence for it is one debugging test by one author.
- **Unchanged:** the test session's reasoning still never reaches a fix session ([ADR 0014](0014-frozen-acceptance-tests.md)). No size limit is set on the history; its size is recorded.

## Related

- [ADR 0006](0006-agentrunner-adapter-seam.md): the orchestrator, not the harness, owns completion
- [ADR 0009](0009-factory-product-boundary.md): verification runs trusted commands inside a real boundary
- [ADR 0014](0014-frozen-acceptance-tests.md): frozen tests make the loop safe
- [ADR 0015](0015-contract-review-human-gate.md): what the human reads instead of the diff
