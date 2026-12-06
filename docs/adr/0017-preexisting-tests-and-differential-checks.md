# Evidence from tests that predate the change, and differential checks

- **Status:** Decided. On 2026-11-26: the older-test rule (provenance, card and gate), where new feature tests go, and opt-in differential checks. On 2026-11-27: a redundant added test is shown on the card only, not as a finding.
- **Date:** 2026-11-25
- **Decided by:** @trek-e (2026-11-26; how a redundant added test is shown, 2026-11-27)
- **Research:** [Sumner, "How to Ship Millions of Lines of Agent-Written Code"](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md), candidates 1 and 2; [follow-up research on feature tests](../research/TALK-SUMNER-AGENT-WRITTEN-CODE.md#1-tests-for-new-features-without-test-sprawl)

## Context

Warden already refuses to count agent-authored test count or coverage as correctness evidence, protects verification controls, and captures results through a trusted executor (PRD §7). It does not record whether a passing test existed before the change. A test the change added, or one whose expectation it edited, passes for reasons the change controls; a test that is byte-identical on the trusted base does not.

Jarred Sumner's account of shipping Bun's agent-written AOT compiler rests on exactly that distinction: the suites he trusted "pre predated the project so that way we know that like the agent couldn't have messed with it", and he declined a Rust rewrite of Claude Code because porting its tests would mean "you can't really trust the tests anymore". His second method is differential: the JIT build, the AOT build and the AOT build with types stripped must behave the same, and generated inputs widen the comparison. Bun's published Rust-rewrite write-up confirms the first method (the TypeScript suite run unchanged against both implementations). The InfoQ coverage records the counterpoint that 19 regressions still escaped, so pre-existing tests are strong evidence, not complete evidence.

Warden compares baseline and candidate test *results*. It has no check that compares baseline and candidate *behavior* on the same inputs, which is the useful oracle for work meant to change no behavior.

This ADR is adjacent to proposals in open PR #47: frozen acceptance tests (ADR 0014) and mutation and holdout checks (ADR 0016). It does not depend on either and does not change them.

## Decision

### Older tests (decided 2026-11-26, @trek-e)

- **Record provenance per test.** For every test on the trusted base or the candidate, record whether its file and test body are byte-identical on the trusted base (`preexisting`), changed (`modified`), removed (`deleted`) or new (`added`). Provenance is computed by Warden from the two revisions, never reported by the model.
- **Always show it.** The PR card always shows which tests existed before the change, and lists their evidence first. `added` tests are still shown and still required where the PRD requires them (fail-before/pass-after).
- **Editing or deleting an older test blocks auto-merge.** A `modified` or `deleted` pre-existing test is always called out clearly on the card and blocks auto-merge. It does not count as evidence for the change, and it is still reviewed against approved requirements, as PRD §7 requires for expectation changes.
- **Refactors and bug fixes need older-test coverage.** When the PR is labelled a refactor or a bug fix and no pre-existing test covers the changed code, auto-merge is blocked.
- **New features are exempt from that requirement.** No older test can exist for new behavior. Their new tests get extra review or independent checks instead (for example the frozen tests, mutation and holdout checks proposed in PR #47).
- **Why.** Pre-existing tests are independent evidence of behavior, in the sense of Michael Feathers' characterization tests: they record what the code did before anyone touched it. Test edits in the same PR are the red flag, because they let the change set its own bar.

### Where new feature tests go (decided 2026-11-26, @trek-e)

@trek-e's goal is no test proliferation each time a feature is added, with a new function-level test only for a completely new function, following established practice. The sources (Software Engineering at Google ch. 12; Beck's Test Desiderata; Shi et al., FSE 2014) agree with the goal but warn against growing an existing test case to cover new behavior. They also measure redundancy by what a test catches, not what it runs. Decided (the last bullet on 2026-11-27):

- **New behavior is a new case in the existing suite.** A feature or bug fix on existing code adds new test cases inside the test file or suite that already exercises the unit it extends, reusing that suite's fixtures and helpers. It does not edit existing cases. That stays the blocking condition above.
- **New test files only for new units.** A new test file, harness or fixture set is created only when the change adds a public unit (function, module or class) with no existing test home.
- **Provenance records placement.** For each `added` test, record whether it sits in an existing test file or a new one.
- **Review reports sprawl.** A new test file, harness or fixture set for code that already has a test home is a Review finding, unless the change adds a new unit.
- **Redundancy is measured and shown, not blocked.** Where mutation checks run (ADR 0016), the card lists added tests that killed no mutant the pre-existing suite missed. This is shown on the card only: it is not a finding and does not block merge.

### Differential checks (decided 2026-11-26, @trek-e)

- **Optional differential checks, off by default.** For an item whose approved scope says it should not change behavior (refactor, performance work, dependency update, port), a repository may enable `verification.differential`. Warden runs the trusted base and the candidate on the same inputs in the isolated workspace and compares outputs. Any difference is a finding. Inputs come from the repository's own fixtures or recorded cases, or from generators when enabled.
- **Checks must prove they can fail.** Generated inputs and fuzzers count as evidence only if, in the same run, they catch a planted defect in a throwaway copy. A generator that catches nothing planted is reported as ineffective, not as passing. This is the same idea as ADR 0016's mutation testing, applied to inputs.
- **Unsupported is never a pass.** A language or project shape the differential runner does not support is reported as `differential: unsupported` on the card. It neither passes nor blocks by itself.

### How differential checks are configured and run (W-37, #97; shape decided by the owner 2026-12-06)

`verification.differential` in the default-branch `warden.yml`. Absent or `enabled: false` (the default): nothing runs and the card says nothing about it.

```yaml
verification:
  differential:
    enabled: true
    command: node          # runs ONE input: `command args... INPUT` (the input is the last argument)
    args: [run.js]
    generators:            # each is a command run on the base; every stdout line is one input
      - { id: multiples, command: node, args: [multiples.js] }
      - { id: fixtures, kind: recorded, command: node, args: [fixtures.js] }   # the repository's own recorded cases: fixed inputs, no proof needed
    plant: { command: node, args: [plant.js] }   # plants a defect in a throwaway copy of the base
    kinds: [refactor, dependency, performance, port]   # the default; the work kinds meant to change no behavior
```

- **Input contract (decided):** what a revision produced for one input is its exit status plus its stdout. stdin and stderr do not count.
- **Which work:** only a pull request whose triage work kind is in `kinds`. A pull request of another kind gets no differential line.
- **Planted defect (decided):** the repository-supplied `plant` command runs in a throwaway second copy of the base. A generated generator counts only if, in the same run, it distinguishes that planted copy from the base; otherwise the card names it `ineffective, not used`. Without a `plant` command (or when it fails) no generated generator can prove itself, so each is reported ineffective. A `recorded` generator needs no proof.
- **Where (decided):** Review only, on a contributor pull request, with the operator's `--source` repository holding the base and the head (`run --task review`, one item or a scan). Implement does not run it: it handles bugs and features, which change behavior.
- **Boundary:** the base, the head and the planted copy are checked out from `--source` and every command runs inside the Seatbelt boundary, so a generator or probe that needs the network or a write outside its workspace is denied: the generator is `failed` (or the head's different exit status is a difference), never a silent pass.
- **Result:** any difference is a major finding on the changed source file (`test-scan-differential-N`, recomputed by Warden). An ineffective or failed generator, a missing `--source` or `command`, and an unsupported shape are named on the card and neither pass nor block.
- **No limits:** no timeout, input count or output size is set, because no model or measurement defines one.

## Consequences

- The executor needs a per-test identity stable enough to compare across revisions. Test frameworks differ; the first version can work at file granularity and refine later.
- Differential runs roughly double verification time for the items that use them. They are opt-in and limited to behavior-preserving scope.
- A finding from a differential difference follows the 2026-11-24 ruling that a finding is a finding; it can block merge.
- The card gets one more line (provenance summary) and, when enabled, a differential result.
- The coverage gate needs to know which tests exercise the changed code. Where Warden cannot tell, the code counts as not covered, consistent with PRD §7 (auto-merge blocks without meaningful evidence). How coverage is measured per language is for build planning.
- Finding a unit's test home needs coverage or the repository's test layout. Where Warden cannot tell, it reports the placement as unknown rather than raising a sprawl finding.
- The refactor and bug-fix gate depends on the item's label being right; a mislabelled feature that is really a refactor would skip it, so the gate rests on the item being classified correctly.

## Open questions for the owner

1. ~~Show provenance on the card only, or also gate on it?~~ Decided 2026-11-26 (see Decision).
2. ~~Adopt `verification.differential` as opt-in, off by default?~~ Decided 2026-11-26: yes.
3. ~~Adopt the refinement on where new feature tests go?~~ Decided 2026-11-26: yes. ~~Is an added test that kills no new mutant a finding, or shown on the card only?~~ Decided 2026-11-27: shown on the card only.

## Related

- PRD §5 Implement, §5 Review, §7, §11
- ADR 0008 (risk, evidence and merge authority)
- PR #47 proposals: ADR 0014 (frozen tests first), ADR 0016 (mutation and holdout checks)
