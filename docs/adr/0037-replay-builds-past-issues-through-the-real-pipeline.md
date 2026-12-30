# Replay builds past issues through the real pipeline and is scored by the fix's own tests

- **Status:** Proposed working draft (2026-12-15). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-15
- **Asked for by:** @trek-e, 2026-12-14, in the thread "Find why two models score the same on replay": "read issue, diagnose to find if feature or fix, branch to feature build or fix build, then code review/secuirty review/adverserial review, then test the patch to confirm it fixes"; and "move away from 'one project specifc set of three commands' to a 'attach it to a repo and let it run and learn and adapt and improve'".
- **Builds on:** PRD §11 (replay), [ADR 0005](0005-releasable-and-configurable-per-repo.md) (per-repo config), [ADR 0014](0014-frozen-acceptance-tests.md) (frozen tests), [ADR 0016](0016-verification-loop-and-test-quality-evidence.md) (executor loop, mutation, hidden checks), [ADR 0017](0017-preexisting-tests-and-differential-checks.md), [ADR 0018](0018-measured-not-estimated.md), [ADR 0027](0027-replay-cases-are-validated.md) (cases are checked before they count), [ADR 0034](0034-every-ai-function-gets-the-tools-it-needs.md) (no unmeasured cap)
- **Evidence:** the Dec 14 Qwen4 maintainer-set run scored 30 of 51 by matching review findings to curated lines. Of the 16 findings it counted as false, 15 were checked and found to be real defects, and one partly real. No report or results file for this run is in the repository; it should be added or the run repeated (2026-12-29). A line-match oracle cannot tell a wrong answer from a defect the curator did not list.

## Context

The maintainer replay set (ADR 0018, ADR 0027) scores two things: whether triage picks the curated label, and whether review comments land on the curated lines. That measures the "a model reading code is the filter" design that the research behind ADR 0014 and ADR 0016 rejected. Warden's own build path never ran in replay: no test session, no frozen tests, no executor loop, no hidden checks. So the number could not say whether Warden fixes an issue, and it marked real findings as false.

Tom's bug-fixer, feature-builder and triage-review scripts fix gsd-core defects on the same model and pass the tests. They are a baseline for the steps, not code to copy: they are written for one repository.

## Decision

### A build case is a past issue at the commit before its fix

A build set (`"kind": "build"`) names a repository block and cases. Each case holds the issue as filed (title and body, not the later discussion), the base commit (the fix's single parent), the fix commit, and `hidden`: the test files the fix added or changed. `run` optionally narrows which of those files are executed. Nothing else about the fix is given to any session.

The repository block is configuration, not code (ADR 0005):

- `testFiles`: the command that runs named test files, with a `{files}` placeholder. An argument that is exactly `{files}` becomes one argument per file; `{files}` inside a longer argument becomes the files joined by spaces.
- `testPaths`: the globs that say which paths are tests (ADR 0017).
- optional extra `checks` and `mutation`.

### Each case runs Warden's own pipeline

1. **Oracle check (ADR 0027).** The fix's hidden tests must fail on the base and pass on the fix. A case that does not do both is not counted.
2. **Triage** reads the issue with the repository at the base and gives its kind. The kind maps to a work kind: a likely bug is a fix; a feature proposal is a feature or an enhancement. Anything else stops the case as not built.
3. **Implement** runs as live does: a test session writes tests that must fail on the base, the tests are frozen, a fix session changes code, and the executor runs the checks under the sandbox (ADR 0014, ADR 0016). The `{files}` check runs the files the test session wrote, so a large suite is not run on every turn.
4. **Review** runs on the candidate with the whole changed files, as on a real pull request. Its verdict and findings are reported beside the score. They do not gate the score yet.
5. **Score.** The fix's hidden tests are copied onto Warden's candidate and run by the executor. The case passes when they all pass.

### What the replay stands in for, and says so

A past issue no longer has a live owner to answer. Three answers are taken from history and each is marked `replay-historical` in the ledger:

- an order named `replay-build` allows Implement;
- a feature's approved criteria are the issue's own acceptance section, or triage's proposed acceptance if there is none;
- a boundary class the issue text raises is answered "proceed", since the real fix went ahead.

### Dependencies are prepared once per lockfile

For an npm repository, the base's lockfile is installed once into a cache with `npm ci --ignore-scripts`, keyed by the node version and the lockfile. Each workspace links to it. Install scripts do not run.

### Attempts

Live Implement has no attempt cap. In replay a model that fails the same way would retry without end, so a case makes one Implement attempt unless `--implement-attempts N` asks for more. This is the size of the run being measured, not a limit on live work (ADR 0034).

Inside an attempt, the verify loop takes `verification.loopTurns` from the repository's configuration, as live does. Unset, it has no turn limit, so a case runs until its checks pass or the run is stopped. Each finished session is printed as progress and recorded in the report with its turns, tool calls and wall time, so a limit can later be set from measurement.

## Not built yet

- A separate security review and adversarial review, and a rule that every finding is fixed or shown not to be a defect.
- Running the repository's full suite on each candidate. For gsd-core it takes about 47 minutes across CI shards. Until it runs, "the rest of the suite stays green" is not measured.
- Mutation in the loop unless the set's repository block configures it.
- Ecosystems other than npm for dependency preparation.

## Proposed amendment (2026-12-30): a clean workspace, chains of issues, and regressions

From the podcast "AI That Works", set against Warden's code ([research note](../research/PODCAST-AI-THAT-WORKS-2026-12-30.md)).

**1. The fix is not in the workspace.** The decision above says that nothing else about the fix is given to any session. The Implement workspace is a full clone of the lookup clone (`git/workspace.ts`), and the oracle check needs the fix commit in that clone, so the fix is in the workspace's Git history. The same steps in a scratch repository could print the fixed file. Today's sessions have file tools only, and no session was seen to do this. For replay, the workspace is built from the base commit alone, with no remote and no shared object store, and a test shows that the fix commit cannot be resolved there. This comes before any arm with a shell or a container.

**2. A chain case.** Every case above starts from the human code just before the real fix, so replay cannot show whether Warden's own work makes its next work harder. A chain is an ordered list of past issues that touched the same part of the code.

- **Validity, no model:** applying only the listed real fixes in order, each issue's hidden tests fail before its fix and pass after it, and every earlier hidden test still passes. A chain that needs an unlisted commit is rejected ([ADR 0027](0027-replay-cases-are-validated.md) over a sequence).
- **Two arms for each issue after the first:** Warden starts from the human code at that point, or from its own earlier candidates. The issue, the hidden tests, the model and the budget are the same. The difference between the arms is the decay. SlopCodeBench, the public benchmark of this shape, has no such control, so its results mix later steps being harder with the code being worse.
- **What is carried forward** is what live Warden would have merged: a candidate that passed Warden's own gates, even where a hidden test then fails. Otherwise the issue is skipped, and later ones that depend on it are marked not comparable.
- **Reported per issue:** solved, solved with every earlier hidden test still passing, did not complete, findings, tokens, and erosion of the touched files. The chain is the unit for statistics, because issues inside one are not independent.
- **First step, no model:** count the valid chains in the pilot repository's history. Fixes whose tests name internal functions will rule many out. If too few remain, this stops here.

**3. Regressions without the full suite.** "Not built yet" says that the rest of the suite is not measured. A code graph can name the existing tests that reach the changed symbols, and the executor can run those on each turn. The choice is first checked on past changes that broke a test: does the picked set hold the test that failed? Until it misses none it adds evidence and never replaces the full suite. Dynamic imports and fixtures read from disk are known blind spots, and an unknown runs everything.

**4. Wrong fixes are kept.** A candidate that fails the hidden tests, or that the maintainer later rejects, is stored with its case, and the case's hidden tests must keep rejecting it. A stored wrong fix that passes shows that the tests are too weak, which is the gap ADR 0027 names ("not a subtly wrong expectation").

## Consequences

- The replay number now says whether Warden fixed the issue, judged by the fix's own tests and not by a curator's line list.
- A finding the curator did not list can no longer count against review, because review no longer decides the score. This holds for a build case. The review bar of PRD §11 is unchanged until the owner rules which of the two decides the pilot (PRD §12, 2026-12-29).
- The proof runs where the executor's sandbox runs, which today is macOS.
- The maintainer review set stays for measuring review on its own until the review stages above are built.
