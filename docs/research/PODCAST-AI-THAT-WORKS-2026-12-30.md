# Podcast "AI That Works": 52 sessions set against Warden

**Domain:** what two practitioners' weekly sessions on coding agents, software factories, evals and verification support, weaken or add to Warden's design.
**Researched:** 2026-12-30, against `main` at `53eb42b`, at the owner's request ("research the transcripts of the podcast here https://github.com/ai-that-works/ai-that-works").
**Confidence:** HIGH that the sessions say what is recorded here (every transcript in the repository was read whole). LOW to MEDIUM as evidence for Warden: almost nothing on the show is measured, almost all of it used frontier models, and both hosts sold tools in this field. HIGH for the five gaps in Warden's own code, which were read in the code and do not depend on the podcast.

## Source

| Item | Fact |
|---|---|
| Repository | https://github.com/ai-that-works/ai-that-works at `fa6cc92` (2026-12-19), 89 dated entries |
| Hosts | Vaibhav Gupta (Boundary, which makes BAML) and Dex Horthy (HumanLayer; by his own word at Factory from November 2026) |
| Read whole | 52 transcripts, 2025-11-18 to 2026-12-15, about 650,000 words |
| Read from video captions | 12 older sessions. Captions carry no timestamps |
| Read from written notes only | 25 sessions. The notes are written by AI, and several contradict the talks, so they count for little here |
| Damaged | 2025-11-18 ends early, 2026-02-03 starts late, 2026-02-17 is cut near its end, 2026-03-17 loses one speaker after 56:43, 2026-10-06 holds one recording twice |
| Not seen | Screens and whiteboards. The papers below were read through a page summariser, not line by line |

The transcripts are not stored here. Times below are the transcripts' own.

## Result

**Nothing in the sessions reverses an owner ruling or an ADR.** The hosts reach most of Warden's rules by practice: tests before code, a person approves the plan and not the diff, a fresh reviewer, code decides and the model proposes, few tools, repeated corrections become checks. Horthy's "12 Rules" and the Cefalu and Horthy workshop already have notes ([12 Rules](TALK-HORTHY-12-RULES.md), [workshop](TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md)); this one covers what they do not.

## Five gaps in Warden's code

Each was read on `main` at `53eb42b`. Nothing has been changed.

| # | Gap | Where | What prompted it |
|---|---|---|---|
| 1 | Triage reads the `HEAD` of the operator's local clone. Nothing compares it with GitHub's default branch, and the prompt calls it the repository "at the time of this issue". An old clone can yield a confident "not actionable" on a live bug. Implement already asks GitHub for the branch head | [`run.ts`](../../packages/warden/src/commands/run.ts) lines 242 to 244; [`triage/slice.ts`](../../packages/warden/src/triage/slice.ts) line 89 | Horthy's journal of 2025-08-05: research on a branch not updated for more than six months found no bug, and the next attempt "fixated on the previous bad research" |
| 2 | A check result holds the exit code and output, not how many tests ran. A suite that skips most of its tests looks like a whole one | [`executor.ts`](../../packages/warden/src/verify/executor.ts) line 16 | In the files of 2025-10-28 a loop logged "All tests pass ... 2/2" while the project held 364 tests. The code was read and not run |
| 3 | Triage puts issue and comment text between plain lines (`BODY:`, `--- comment by NAME at TIME ---`), with more of Warden's instructions after them. A reporter can type the same lines. Recorded maintainer rulings already get a block that cannot be closed from inside (`asData`) | `triage/slice.ts` lines 45 to 57; [`prior.ts`](../../packages/warden/src/retro/prior.ts) line 12 | A support ticket with a fake "message terminated" line took over an agent (2026-03-17, 03:30, told second-hand) |
| 4 | A build replay's workspace is a full clone, so the real fix is in its Git history, although ADR 0037 says that nothing about the fix is given to a session. The same clone and checkout in a scratch repository could print the fixed file | [`workspace.ts`](../../packages/warden/src/git/workspace.ts) lines 13 to 15; [`build.ts`](../../packages/warden/src/replay/build.ts) line 168 | "It's tricky to prevent cheating" (2026-10-20, 28:14). Today's sessions have file tools only, and no cheating was seen. A shell or a container would change that |
| 5 | The configuration key that groups replay reports holds the model, harness, settings, tools and skills. It holds nothing of the prompt, the rules or the schema, so runs of two prompts share one baseline | [`profile.ts`](../../packages/warden/src/config/profile.ts) lines 78 to 88; [`model-scorecard.ts`](../../packages/warden/src/metrics/model-scorecard.ts) lines 40 to 48 | Asking whether a prompt optimiser could be judged by replay (2025-12-16) |

Two smaller ones: the list of files a fix session may not write leaves out `biome.json`, `.oxlintrc*`, `tsconfig*.json` and import-boundary files (some edits to them are flagged afterwards), and the suppression scan does not know coverage exclusions such as `c8 ignore`. On the show, an agent had allowed the import that the rule file existed to forbid (2026-02-10, 44:43).

## What the measurements say

1. **Agent code gets harder to work in over a sequence.** SlopCodeBench gives an agent one step at a time, each in a new session on its own earlier code: 36 problems, 196 steps, Python. No agent finished a whole problem, the best passed 14.8% of steps, and structural erosion rose in 77% of runs ([arXiv 2603.24755](https://arxiv.org/abs/2603.24755)). Later steps are also larger, and the paper has no arm that separates the two causes.
2. **Erosion does not predict the next failure.** In the same paper its correlation with passing the next step is −0.018 (Table 6). No session mentions this. Instructions to write clean code lowered the starting level and not the rate.
3. **Tests miss contradictory state.** A Boundary engineer ran one small feature 200 times on one frontier model. In 12.5% of the runs the data structure could hold states that contradict each other, and "the tests were green the entire time" (2026-08-18, 18:41 to 21:21). One toy project, sorted by the speaker himself.
4. **Naming the functions that got more complex helps structure without hurting correctness** ([arXiv 2611.23817](https://arxiv.org/abs/2611.23817), four models, three benchmarks, Python). By our reading the effect was small on the benchmark that changes existing projects, which is Warden's case.
5. **A prompt tuned by a machine learns the answers.** In one study of the GEPA optimiser, nearly half of the winning prompt was a memorised answer key that earned nothing, and the gain on unseen topics was much smaller than on the tuning cases ([arXiv 2610.12601](https://arxiv.org/abs/2610.12601)).
6. **A set that was tuned on stops measuring.** In the run files of 2025-12-02, all 21 receipts worked on passed, and 306 of the other 329 did (compared for this note).

## What Warden takes

All proposed, each an arm to test or a fact to record. None adds a gate, a limit or a schedule, and none is judged on time.

| # | Point | Where |
|---|---|---|
| 1 | Triage names the default branch commit it read, and refuses a clone that does not hold it | PRD §5 Triage |
| 2 | Record how many tests were found and how many ran | Amendment to [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md); PRD §7 |
| 3 | Untrusted text enters a prompt in the block that rulings already use | Amendment to [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md); PRD §5 Triage |
| 4 | A build replay workspace holds the base commit only | Amendment to [ADR 0037](../adr/0037-replay-builds-past-issues-through-the-real-pipeline.md); PRD §11 |
| 5 | A digest of the prompt, rules and schema in every replay report, and separate baselines | Amendment to [ADR 0018](../adr/0018-measured-not-estimated.md); PRD §11 |
| 6 | **Chains:** related past issues replayed in a row, on Warden's own earlier code and on the human code | Amendment to ADR 0037; PRD §11 |
| 7 | The plan lists files, signatures and new dependencies as data, and code checks that list before approval (2026-01-27, 1:32 to 1:35) | Amendment to [ADR 0015](../adr/0015-contract-review-human-gate.md) |
| 8 | Changed data shapes on the card, and one question about them in Review | Same amendment |
| 9 | The functions a change made more complex, returned inside the fix loop as information | Amendment to ADR 0016 |
| 10 | Existing tests a change can reach, run each turn and checked against the full suite | Amendment to ADR 0037 |
| 11 | A dream run counts what sessions keep looking up, across different items | Amendment to [ADR 0039](../adr/0039-dreaming-an-optional-self-improvement-loop.md) |
| 12 | A third skill arm: the skill's text placed in the prompt by code | Added to the open list of [ADR 0035](../adr/0035-skills-are-trusted-base-guidance-loaded-by-task.md) |
| 13 | Code proves that the environment works before a model session starts | Amendment to [ADR 0040](../adr/0040-solo-on-local-hardware-and-enterprise-on-azure.md) |
| 14 | An MCP server can be offered with OpenCode's code mode off, as its own arm | Evidence in [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md) |
| 15 | The smaller ideas: retest stored reproducers, store wrong fixes with a case, restart from the base when the plan was wrong, remove before replacing, look for an existing helper | PRD §12, recorded and not taken |

## The owner's open questions

The sessions bear on six questions in PRD §12. The evidence was added there, and every one of them stays open.

| Question | What the sessions add |
|---|---|
| One approval for a feature, or two? | Writing one worked example changed a design before any code (2026-04-28, 45:53). It supports bringing tests back when they settle something new |
| What decides that the pilot may go live? | Points 1 and 6 above: a few chains beside single issues, and figures from cases that were not tuned on |
| Several items at once? | Timing tests at Boundary "consistently fail" with three working copies running (2026-09-15, 06:22). A test that fails only under load would count as fail-before evidence |
| When do containers come? | Practitioners call the environment inside the container the hard part (2026-08-25, 35:29; 2026-09-08, 33:40) |
| May the judge of outgoing requests allow one? | Theft needs untrusted text, private data and a way out together (2026-03-17, 06:59). Today the way out is closed; a judge that may allow opens it |
| Which replay cases are critical? | Keep "never does X in any run" and "does Y in enough runs" as separate limits, because one average hides both (2026-03-31, 08:17 to 10:27) |

## What it supports

- **A decision model as router and never as judge** ([ADR 0019](../adr/0019-decision-model-router.md)). At Rippling, Jev sorted messages well and failed at deciding whether a question had been answered (2026-09-29, 27:40 to 28:58). Internal evals, no figures, and the speaker doubts his own set-up.
- **OpenCode for the work that writes code, a throwaway sandbox per task, and a separate request for the typed answer.** Widely shared practice, measured by nobody on the show.
- **An unattended loop may not add to its own work** (PRD §5 Review, "overbuilt is a bug"; ADR 0039). In the files of 2025-10-28, 17 of 24 phases marked complete had never been asked for.
- **Approvals live on GitHub and no process waits for them** (PRD §8). HumanLayer's first product failed partly because its customers' agents had to be rebuilt to stop and resume (2025-12-23, 18:57 to 20:46).

## Not taken

- **Fixed limits:** three to five attempts, 40% of the window, a restart at 100,000 tokens. None is measured, the hosts disagree on them, and the ruling of 2026-11-29 stands.
- **"Let the model decide how many agents to use"** (2026-12-15, 19:12). Against [ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md), and argued from frontier models only.
- **"Delete the old tests first"** (2026-11-17, 33:00). Against ADRs 0015 and 0017.
- **Agents without a sandbox** because the model is "smart enough" (2026-08-25, 31:14). Against PRD §3, with no evidence.
- **A prompt optimiser now.** There are 20 clean Triage cases and no Review holdout. ADR 0039 already names GEPA for later. It would then have to pass a check that refuses text copied from its tuning cases, which also stops planted issue text from becoming an instruction.
- **A flag as a reason to merge.** The door type is set by the configured classes (ADR 0015).
- **Numbers from the show that do not hold up:** "A/B testing 200 agents" was one condition sampled 200 times; "40% slop", "90% against 50%" and "10% to 80%" are a guess, a tweet and a second-hand story; 33% strict on SlopCodeBench came from six problems, one run each.
