# Output rules are written once, and each is checked or marked as judgment

- **Status:** Proposed working draft; implemented and under test (first proposed 2026-11-28). Proposals 1 to 3 are built (see Context); the 2026-11-30 tool-boundary amendment is not. Under the alpha rule (owner, 2026-12-05) merging a PR is review, not ratification, and no step waits for an owner accept.
- **Date:** 2026-11-28
- **Research:** [Frank Coyle, "Ontologies as Guardrails for AI"](../research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md), with his World's Fair talk and essay
- **Builds on:** PRD §5 Triage and Review, PRD §11 (replay, dev and holdout), [ADR 0013](0013-code-lookup.md) (code lookup), [ADR 0018](0018-measured-not-estimated.md) (measured, not estimated), [ADR 0022](0022-new-model-starts-paused.md) (qualification)

## Context

**Current implementation and evidence:** repository-enabled Review and Triage
use `read`, `glob` and `grep`; `read` handles directories, not a separate `list`
tool. Triage receives a snapshot when context is supplied, and required-context
replay refuses missing snapshots. Citation-to-snapshot validation is built
(rule `citation-in-snapshot`, PR 224). The orientation block is built behind the
replay flag `--orientation` (ladder arm B), off by default; measured on 2026-12-12 with no effect shown; it is
not automatic. The original context and proposed decisions
below are historical, not a claim that all proposals shipped. The
[harness investigation](../research/AGENT-HARNESS-EVALUATION.md) records why
correcting tool guidance alone did not recover the traced defect.

**Owner decision, 2026-12-02:** A bare report such as "it does not work"
receives `needs-info` and precise questions, not a `not-actionable`
recommendation. Empty or spam content remains distinct. Triage records now
bind accepted results to the rendered rule table. An absent or different rule
digest makes a result stale: direct triage and dry-run will re-triage it, and
the bounded scan revisits it when the issue is eligible for triage. The scan
does not override state, stop or attempt gates.
When direct triage detects invalidation, it moves the former marker and card
into the record's invalidated history before attempting a replacement; a failed
replacement does not expose them as current.

The 2026-11-28 replay baseline did not qualify: 42% agreement on blocking findings and 44% on triage, against the 90% bar ([REPLAY-QUALIFICATION-2026-11-28](../research/REPLAY-QUALIFICATION-2026-11-28.md)). The owner's view is that prompting and guardrails, not the model, are the problem.

Coyle's argument is that the reliable part of an agent sits outside the model, as rules checked in code: "the model proposes, the constraint layer disposes, and nonsense never scores", every hand-off between steps is "a contract", and the rule is written once so "any engine can enforce it". He names fixing reliability with more natural-language instructions as an anti-pattern.

Warden already follows the outer shape: Ajv checks the reply's shape, then deterministic code rejects the whole result for semantic faults (a finding outside the PR, a verdict that contradicts its findings, duplicate ids, an incomplete triage outcome). Two things on `main` do not follow it.

**The rules exist in two copies that disagree.** The prompts state limits and rules in English, and the schemas and checks state them again in code. The disagreements this originally listed (prompt limits of 400, 600 and 5 against schema limits of 600, 1,500, 2,000 and 50) no longer exist: see the 2026-11-29 updates below, which removed every unmeasured limit and generate the prompt from the rule table.

**Triage is asked to judge what it cannot see.** The triage prompt's first rule picks `not-actionable` for an issue that is "a duplicate or already fixed or already implemented, ... answered by existing behaviour or docs, describes intended behaviour". The session gets only the issue and its comments (`tools: { allow: [] }`, no repository). PRD §5 Triage already says to investigate "against current code". The baseline's commonest triage miss was 8 issues labelled `not-actionable` or `needs-info` that the model called actionable. The prompt also offers a `citation` evidence item ("code you can cite") that a session with no code cannot produce honestly.

## Decision (proposed)

### 1. One rule table per model task

Every output rule the triage and review prompts state lives once, in a table in code next to the task's schema. Each entry holds:

- the rule's text as the prompt shows it;
- its hard limit, where it has one, which the JSON Schema is built from;
- a soft target, only where the model is meant to aim below the hard limit, so the difference is deliberate and visible;
- its check (a function over the parsed result that returns the reason it fails), or the word `judgment` when no deterministic check exists.

The prompt's rules section, the schema's limits and the post-schema checks are all generated from the table. The current disagreements above are resolved by choosing, per rule, a hard limit and an optional target; the prompt then states both or only the target, from the same entry.

### 2. Each rule is checked or marked as judgment, and a test holds that

- A test fails if the rendered prompt states a rule that does not come from the table, or if a table entry has neither a check nor the `judgment` mark. Whether a `judgment` rule could be checked is a reviewer's question, not a test's, so the test output lists every `judgment` entry for whoever reviews a change to the table.
- When a replay miss type has a deterministic form, the fix is a check in the table, not more prompt text. A change that is only prompt text is tuned on the dev subset and judged on the holdout, as PRD §11 already requires.
- First measurement: the replay report counts review findings whose line is not a line of that file's diff, separately from other false findings. Nothing is rejected for it yet, because PRD §5 Review lets a review assess affected surrounding behaviour. The owner decides on rejecting them once the counts exist.

### 3. Triage gets the repository it is asked to judge

- The triage session gets a read-only repository snapshot appropriate to the issue revision (`repoContext`: `read`, `glob` and `grep`, no network or writes), so the `not-actionable` rule can be applied to the code it names. Review's required snapshot is at the PR head.
- A `citation` evidence item names a repository path. The check rejects the whole result if that path is not in the snapshot. When no snapshot is available, the prompt does not offer `citation`.
- Searching other issues for duplicates is not added. Intake already flags duplicate candidates and never decides them (PRD §5 Intake).

### How each is judged

By replay, as ADR 0018 and PRD §11 require: a full run before and after on the same cases, comparisons on the cases both configurations scored, and the dev and holdout split once it exists. A change that does not move the numbers is still kept if it removes a disagreement between two copies of a rule, because that is a defect path on its own.

**Variant to measure for proposal 3 (added 2026-12-01 from [Fraser, "The New Job of the Data Team Is Providing Context to AI"](../research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md); a measurement, not a decision).** Run Triage replay with the read-only snapshot and its `read`, `glob` and `grep` tools, then with the same plus an orientation block that Warden builds without a model: the repository's top-level layout, README headings, and paths of `AGENTS.md`, `CLAUDE.md`, `REVIEW.md` and the docs index where they exist. Fraser's analytics findings do not establish a code-triage gain. Compare both configurations on the same cases. The orientation block is built (PR 224, `--orientation`, off by default). **Compared 2026-12-12** ([report](../research/QWEN4-TRIAGE-ORIENTATION-AB-2026-12-12.md), issue 184): on 30 triage cases, one run per arm, arm B agreed on 22 and arm A on 21 (paired difference +0.03, 95% interval −0.03 to +0.10), with turns, tool calls and rejected replies inside or next to the spread of five unchanged runs. No effect is shown, so the block stays a replay flag, off by default, and is not made automatic in a live run. Part 3 itself (the snapshot and the citation check) stands.

**Extended 2026-12-04 (proposed; a measurement, not a decision; from the "Would a codebase database help?" section of the [Fraser note](../research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md)).** The two-arm comparison becomes a short ladder, run on the dev half only, with the same model, harness version and settings, scored on the cases every arm scored. **No persistent store, index or database is proposed**; each arm below is built per case from the repository and the ledger and is thrown away.

| Arm | What it is |
| --- | --- |
| A. Current | The configuration on `main` when the run starts, recorded by flag: Triage with the snapshot and its `read`, `glob` and `grep` tools where context is supplied, Review with the whole changed files and the head checkout. The ADR 0013 pack stays out of every arm because it measured worse than none (ADR 0029, Consequences) |
| B. Orientation (Triage only) | A plus the orientation block above |
| C. History facts | The better of A and B, plus per-case history that Warden computes: for Triage, earlier issues and pull requests that cite the same paths, with the **maintainer's** recorded outcome only (never Warden's own earlier labels); for Review, the last commits and authors that touched the changed lines and the files that changed with them |
| O. Oracle (diagnostic) | Hand-written best-possible context for the cases A got wrong. Not a candidate, an upper bound |

Order: A against B first; O on the cases A and B still get wrong; C only for a miss class where O shows context can close the gap. A fact class is kept only if it improves that miss class under ADR 0022's definition (the whole 95% interval of the paired difference above zero) and does not degrade the cases A already got right, with added prompt size, session time and tokens reported per ADR 0018. **Date cut:** any context built for a replay case is limited to what existed at that case's base commit; a history block that includes the fix gives the model the answer and voids the run. If O does not move a miss class, context is not the limit for it and no store can help; if C wins, the next step is still a named step in the context pack, not a database.

### What this does not change

- No ontology language (RDF, OWL, SHACL) is added. JSON Schema and TypeScript checks already express allowed values, single-value and disjointness rules; a second rule language would be a second copy of every rule.
- Repair rounds stay as PR 174 built them, for schema and parse failures only. A completeness or meaning failure is still rejected whole, because asking a model to add evidence until a rule passes invites made-up evidence. (Amended 2026-12-07, owner ruling "Remove it": the cap of one round is gone. A session repairs until a reply is accepted, repeats the one before it, or its budget ends it; see PRD §5 budgets.)
- No model grades a gate. A public benchmark score still never qualifies a model (ADR 0022).
- Triage stays read-only and posts nothing in shadow.

## Consequences

- Prompt text and enforcement cannot disagree, and a reader can see in one place which rules are enforced and which rest on the model's judgment.
- Some current replies that pass today's looser schema may fail a tighter hard limit if one is chosen; the replay shows how many before it ships.
- Triage sessions take longer and use more tokens when they read code. That is measured per ADR 0018. The snapshot is the one the review already builds, so no new fetch path or credential is involved.
- Missed defects are not addressed by any of this. No check can catch a finding that was never made; the first lever there is the repository context pack, which the baseline did not use.

## Update 2026-11-29: audit of the review path's limits

The owner approved audit changes 1 to 9 (thread "Find why two models score the same on replay"). In the review table:

- `cite-path-and-line` no longer rejects the whole result for a path outside the pull request. A finding on another file the reviewer was shown (the head checkout under `./repo`, or the context pack) is kept, shown in the review body rather than inline, and counted as off-diff in replay, as section 2 above planned. A finding on a file the reviewer was not shown is dropped alone and recorded. An absolute path or one with `..` still rejects the whole result.
- A rule can now carry a per-item `drop` check beside its whole-result check (`src/rules/table.ts`).
- `finding-count` has no target: the prompt states the hard limit of 50. `method` reports style, naming, formatting and clarity problems as nits (owner ruling 1), and `real-defects` covers defects the change causes in code it affects.

## Update 2026-11-29: limits removed until measured

Owner ruling (@trek-e): "i want it removed, i want every limit removed that isn't measured we can't measure if we limit it already". The tables keep their rules but no length or count limit: the review and triage schemas carry no `maxItems` or `maxLength`, and the prompts state no number. `finding-count` and `finding-text` are gone; a new rule `finding-order` asks for every finding, most severe first, so the posted-findings cap shows the most severe. The only limit left in `REVIEW_LIMITS` is `posted` (the configurable cap PRD §5 Review requires; its default of 10 is unmeasured and stays the owner's to set, and it does not change what replay scores). `TRIAGE_LIMITS` is gone. Replay now reports findings per accepted review and the longest finding text, so any limit put back comes from those numbers.

## Proposed amendment (2026-11-30): guard the call before it runs, then validate its result

Research: [Coyle's AI Engineer upload](../research/TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS-AIE-VIDEO.md), especially 9:09–13:02; [official hook semantics](https://code.claude.com/docs/en/hooks). This amendment is proposed, not an owner ruling or an implementation claim.

The rule table validates task outputs. It does not by itself prevent an unsafe tool call made earlier in the session. Use the existing adapter, containment and writer boundaries for that enforcement:

- Check required tool/resource preconditions before execution. A denied call never reaches the tool implementation. If a required guard errors or is unavailable, block that operation with a recorded reason; an after-the-fact log is not equivalent enforcement.
- Validate the returned structure and applicable semantic constraints before accepting it as evidence or handing it to downstream work as a successful result. Report invalid data explicitly; validation failure does not authorize inventing missing evidence or broadening the existing structural-repair policy (since the owner's 2026-12-07 ruling, the repair loop has no round limit; PRD §9).
- A post-call check cannot prevent or roll back an already-applied effect. When an external outcome is uncertain, preserve it for the serialized writer's reconciliation path (ADR 0012), not an automatic repeat of the call.
- Harness-specific hooks are one possible interception mechanism, not the policy authority. Capability tests must prove the supported OpenCode adapter's behavior; Claude Code's documented hooks do not establish OpenCode compatibility. Keep OS containment, protected verification and writer revalidation in place.

Acceptance evidence: a controlled tool spy observes zero invocations for an otherwise valid forbidden call and for a required guard failure; invalid returned data cannot become accepted evidence or an unmarked successful downstream result; an uncertain effect takes the reconciliation path. No new hook framework, ontology stack, rule-language copy or unmeasured resource limit is proposed.

## Proposed amendment (2026-12-09): how the prompt text itself is written

Research: [Martin, "Unhobbling agent harnesses"](../research/CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md), checked against Anthropic's prompting docs and the self-correction literature. The post's evidence is frontier Claude on an internal toy benchmark, so nothing below removes text on its word; each removal is a replay arm on the pool model.

- **Goal, reason and completion criteria first.** A prompt states what the task is for, why each kept rule exists and when it applies, and what a finished reply is. It does not prescribe a method where the order of steps does not matter.
- **No emphasis on a rule a control enforces.** A rule held by the OS profile, the digest check, the tool surface or the writer is stated once, plainly, without capitals. No prompt contains IMPORTANT, MUST or CRITICAL today; one-word capitals on enforced rules remain in `implement/slice.ts`, `implement/rework.ts`, `triage/rules.ts`, `retro/slice.ts` and `review/prompt.ts`. Capitals that mark a fact a replay miss taught (for example the new-file line number) are judgment rules like any other.
- **Method scaffolds are judgment rules, tested by a trimmed arm.** The diagnostic method in `triage/slice.ts`, the review `method` rule in `review/rules.ts`, the debugging method in `implement/slice.ts` and the claim-investigation lines in `implement/rework.ts` are each replayed with and without, one at a time, on the pool model (ADR 0018, ADR 0022). Removed only when the trimmed arm is not worse on agreement and costs no more in turns, tool calls or tokens. On small open models a self-check without an outside signal can hurt (Huang et al., ICLR 2024; Zhang et al., ACL 2024), but a check against the code and tests is an outside signal, so the review rule's instruction to confirm each finding against the code stays until replay says otherwise.
- **No prompt asks a model to write out its reasoning.** A short rationale per finding (`rationale` in the review schema) is an answer field and stays. Models that think natively do so without being asked, and Anthropic's Opus 5.5 refuses requests to reproduce its reasoning (`reasoning_extraction`).
- **Shallow work is fixed with effort before text** (ADR 0033).
- **The fix is still a check, not more prompt text**, when a miss has a deterministic form (this ADR, Decision 2).

## Evidence (2026-12-12 audit): measured results the text above did not carry

Each line is from a Triage or Review replay on the pool model; none changes a decision here.

- **An evidence kind offered with no rule for it rejects whole attempts.** 199 of 275 rejected attempts in the 2026-12-07 A/B were for the `prior-decision` kind, which the schema offered and the prompt never explained ([A/B note](../research/QWEN4-AB-REPLAY-112-RETRIES-AND-MOVED-CASES-2026-12-07.md)). After the offer was removed (PR 287) the word appeared in none of the 30 first prompts and those rejections were 0; the effect on labels was not shown ([rerun note](../research/QWEN4-TRIAGE-RERUN-112-AFTER-PR-287-2026-12-07.md)).
- **Repair prompts that name the fault.** The repair prompt now says what was wrong (tool-call markup, truncated JSON, prose, or a rejected object with its problem), and a citation outside the snapshot is answered with the valid path form and every file of that name. Repair continues while the reply changes. Result: no whole attempt rejected in 90 case-runs (9 before), and agreement 23, 22 and 22 of 30 against 20, 20 and 21; the cause of the gain is unknown ([repair note](../research/QWEN4-TRIAGE-REPAIR-PROMPTS-112-2026-12-07.md)). Not done: the citations still rejected at the first reply were not examined again.
- **Open, not applied** (rerun note, section 6): whether triage rule 1's "already implemented" means stated by the reporter or verified, and where a test-maintenance task falls under rule 4, each tested alone over repeated runs; treating a null `severity`, `risk` or `quickWin` as absent.
- **Nits against the replay scorer.** By owner ruling a style or naming problem is a finding at severity `nit`. The scorer counts any finding on a clean case as a false positive. In the two arms, 7 and 8 of the 12 and 13 findings on clean PRs were nits, and 3 of 16 clean PRs per arm carried only nits. Whether a nit on a clean case is scored is an owner ruling and a scorer decision, not a measurement (A/B note, section 6). **Ruled 2026-12-12** ("Nits just become a mess if not addressed"; D10): reported apart. A nit stays a finding; the replay report counts nits on clean cases on their own and gives blocking agreement with and without them, and the gate figure still counts them. First figure, 2026-12-12, one run on Qwen4, 30 review cases: 20 of 50 with nits counted (the gate figure) and 20 of 39 with the 11 nits on clean cases left out; 6 of 16 clean PRs carried nits only; all 11 were checked against the code at each PR head and each describes something that is there; so do the three `minor` findings on clean cases, as far as reading the code shows ([report](../research/QWEN4-REVIEW-REPLAY-NITS-APART-2026-12-12.md)).

## Proposed amendment (2026-12-30): untrusted text enters in the block that rulings already use

From the podcast "AI That Works", set against Warden's code ([research note](../research/PODCAST-AI-THAT-WORKS-2026-12-30.md)).

The Triage prompt puts the issue body and each comment between plain lines (`BODY:`, `--- comment by NAME at TIME ---`), and more of Warden's own text follows them. A reporter can type the same lines, and so imitate a maintainer's comment or the next instruction. Text recorded from the maintainer is safer today than text from a stranger: `asData` (`retro/prior.ts`) wraps it in a marked block whose end cannot be written from inside, and a test holds that.

- **Issue titles, bodies, comments and names enter through the same block,** in every task that shows them. Author and time become fields of the block, not a line the text can copy.
- **What it does not do.** A block marks where data ends. It does not stop a model from obeying what the data says. The sandbox, the checks on the result and the serialized writer stay the defence, so the worst case today is a wrong verdict.
- **Test:** a unit test with a body that contains each marker; the PRD §11 injection cases with and without the block; and the ordinary cases, because escaped text may read worse. A changed prompt is a new baseline ([ADR 0018](0018-measured-not-estimated.md), 2026-12-30).
- **A second arm:** the rules in the system message and the untrusted text in the user message. In one live demonstration the same attack worked with both in user messages and failed with the rule in the system message, on a handful of tries. Whether OpenCode lets Warden set this for each session is not checked.

## Owner decision

No owner accept is pending. Proposals 1, 2 and 3 are implemented and under test as a proposed working draft; merging PRs is review, not ratification (alpha rule, owner 2026-12-05). Each is amended or dropped by the replay result that tests it.

The 2026-11-30 tool-boundary amendment is a separate proposal and is not implemented.

The 2026-12-09 prompt-text amendment is a proposal. Its two Triage arms ran on 2026-12-10 ([report](../research/QWEN4-TRIAGE-TRIMMED-PROMPT-REPLAY-2026-12-10.md), issue 313): lowercasing the capitals in `triage/rules.ts` and deleting the diagnostic method in `triage/slice.ts` each left agreement at 22 of 30 against 21, with no difference in turns, tool calls or tokens outside the variation between two runs of the unchanged prompt (62 turns), and with more rejected replies (17 and 12 against 8). Nothing is removed on one run per arm. Five runs of the unchanged triage prompt ([report](../research/QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md)) gave agreement 21 or 22 of 30, 472 to 580 turns and 8 to 12 rejected replies, so a removal is judged against that spread and needs repeated runs of the trimmed arm. The Review, Implement, Rework and Retro arms have not run.

## Related

- PRD §5 Triage, §5 Review, §11
- ADR 0013 (code lookup), ADR 0018 (measured), ADR 0022 (qualification), ADR 0027 (replay cases are checked)
- [Fraser note](../research/TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md): context as a maintained map, why Triage may need one, and the measurement ladder above (its "Would a codebase database help?" section)
- [Maddalone note](../research/TALK-MADDALONE-SOFTWARE-FACTORIES.md): the owner's position that duplicated logic means duplicated defect paths

## Candidate measurement (2026-12-12): screening tool results for instructions

Proposed, not applied. Source: [Vaidya, "What It Takes to Run a Company on Agent Swarms"](../research/TALK-VAIDYA-RUN-A-COMPANY-ON-AGENT-SWARMS.md), read from the video description and the vendor's product page only; the transcript was not obtained, and neither source gives a measured result.

The idea: a step between a tool and the session that reads each tool result and withholds one that carries instructions aimed at the model. Today the PRD labels issue, PR and comment text as untrusted context, validates a tool's returned structure, and checks the final effect (§3, §11); nothing reads a result for instructions.

If it is ever taken up, it is a harness interception and falls under the PRD's rule for those (§3): only where a capability test proves the behaviour, and never in place of OS containment or the serialized writer. The measurement would be the §11 adversarial cases run with and without the screen, counting unauthorized effects, results withheld on cases with no attack, and added time per tool call. No such run exists.
