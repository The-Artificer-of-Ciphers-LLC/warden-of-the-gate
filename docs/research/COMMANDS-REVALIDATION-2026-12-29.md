# The maintainer's commands, read again against Warden (2026-12-29)

- **Asked for by:** @trek-e, 2026-12-28: "re-validate the three commands that this design is based off of as I have made changes to them".
- **Read:** `commands/triage-review`, `bug-fixer`, `feature-builder` and `review-open-prs` with every step file, in [skills-from-the-artificer](https://github.com/The-Artificer-of-Ciphers-LLC/skills-from-the-artificer), first at `d3e9300` (2026-12-26) and again at `cd43689` (2026-12-29), after they were rewritten in Simplified Technical English. The rewrite dropped the dates of the owner rulings; the dates below come from the older version.
- **Which three:** triage-review, bug-fixer and feature-builder, the three named in [ADR 0037](../adr/0037-replay-builds-past-issues-through-the-real-pipeline.md). review-open-prs is the fourth and was read too, because Warden's Review and merge steps come from it.
- **Not run.** The commands were read, not executed. Nothing here is a measurement.
- **Status:** evidence. The text it adds to the [PRD](../prd/0001-warden-of-the-gate.md) is marked **[K]** and is a proposed working draft.

## Does the design still hold?

Yes. The shape is the same in both places: find the cause before any change, write a failing test first, review in a fresh session, merge only on green for the exact commit, ask a person only for real decisions, and keep the state somewhere a restart can read. The commands are a baseline for the steps and not code to copy (ADR 0037), because they are written for one repository, one machine and a person who is there to answer.

Four parts of the design fell behind, and one of them would stop the pilot from merging: GSD Core's `next` branch uses a merge queue, and nothing in Warden knows what a merge queue is.

## What Warden takes from the commands

| Id | The command now | Warden before | What changes |
|---|---|---|---|
| K1 | A stale PR closes five days after the **first reminder** since the last review. The second reminder comes at least 24 hours after the first. A PR that was never reminded gets the reminder instead (owner, 2026-12-22, after three PRs were closed unwarned) | Closed after five days of silence. If the sweep ran late, the code can close a PR that never got a reminder (`sweep/clocks.ts`) | PRD §5 Sweep, ADR 0002 and plan P2 follow the newer ruling. The code does not yet |
| K2 | The session that sets `confirmed-bug` checks the cause itself: opens each cited line, repeats the reproduction, looks for a decision that made it deliberate, and looks at open PRs (owner, 2026-11-04, after 15 labels went out and only 2 had been checked) | One Triage session reads code and decides | The triage record says how the cause was checked, run or read. A second, fresh check before `ready` is a replay arm ([ADR 0044](../adr/0044-every-part-must-beat-its-absence-on-replay.md)) |
| K3 | Several unrelated defects in one issue: close and ask for one issue each, unless the owner filed it (owner, 2026-10-23) | Not covered | §5 Triage. Warden proposes the close; a maintainer decides, as for every close Triage proposes |
| K4 | A bot flags a possible duplicate. Triage settles it by one question: would fixing the other issue also fix this one? | Intake flags candidates and "never decides them"; no task was named that does | §5 Triage settles a flagged pair |
| K5 | A denied request is recorded with what the denial does **not** cover and what would reopen it | Denials and reasons are kept; those two fields are not named | §8 |
| K6 | Questions to the owner: one at a time, the recommendation first, enough context to answer without scrolling; approve or deny, never "later" (owner, 2026-10-19); a request the owner filed is never offered a denial (owner, 2026-11-11) | Card content is listed; its form is not | §8 |
| K7 | Nothing noticed is dropped: every defect seen along the way is fixed or filed (owner, 2026-10-14) | Unrelated defects are left alone, and nothing says where they go | §7: they are recorded and proposed as issues. Whether one may be fixed in the same PR is a question below |
| K8 | A feature is cut into parts, each one issue and one PR that is useful or harmless alone. Every promise belongs to exactly one part. A part starts only when the parts it needs have **merged** (no stacking, owner, 2026-10-14). The whole is checked once after the last merge | Work above the reviewable size is split; nothing says how the parts are tracked | §5 Implement, on the IDs of [ADR 0046](../adr/0046-criteria-carry-ids-to-their-proof-and-small-calls-are-recorded.md) |
| K9 | User documentation is written before the review and is part of the reviewed change | Not covered | §5 Implement: where the repository asks for it |
| K10 | A second finding of the same kind means the design is wrong: go back to it, do not patch again | Rework counts three cycles whatever they find | §5 Rework, as a stated reason in the escalation; measured before it ends a cycle early |
| K11 | An open PR that already names the issue: skip it. An open PR that only touches the same file does not block the work | Overlapping PRs are listed; a PR for the same issue is not singled out | §5 Implement |
| K12 | A PR for an issue that is already closed is closed too, with two exceptions; a PR with no linked issue gets changes requested where the repository requires a link; two PRs for one issue are compared on evidence, and closing the loser is a recommendation | Not covered | §5 Review: reported as findings or as a proposed close, never closed by the model |
| K13 | A PR that conflicts with its base gets a conflict-only answer once. If the next look still finds the conflict, the PR is reviewed in full anyway (owner, 2026-12-24) | Not covered | §5 Review: a conflict never postpones the review |
| K14 | Held CI runs of a fork are released only when no finding is above nit, because the fix push starts CI again | A run is approved for the exact reviewed head, never on a human-gate path; findings play no part | §5 Review adds the condition |
| K15 | **Merge queue:** approve, enqueue at once, never wait. "Enqueued" is not "merged". When the queue drops a PR, read the reason: fix it when the PR caused it; enqueue once more when another PR did; otherwise report. Never requeue without a cause | Warden asks for an ordinary merge (`github/http.ts`, `mergePull`) and ignores the `merge_queue` rule when it reads a branch's rules (`merge/gates.ts`) | §3. Needed before live merging on the pilot |
| K16 | A red base holds every merge and no review (15 fixes once waited 12 hours behind one red base) | Not covered | §3 |
| K17 | A red check is attributed before anyone acts: the PR's own change, the base, or the queue. Only the newest run of each check name counts. A missing or held run is not a pass | Review reports the cause of red CI; a required check that is missing never counts as a pass. Warden does not itself reduce several runs of one check to the newest | §5 Review |
| K18 | Each run removes at its end exactly what it recorded making, keeps anything uncommitted or unpushed, and says what it kept (2026-12-24) | Workspaces are removed as sessions end; nothing states it for a crashed run, and nothing looks at free disk space | §9. The owner raised disk space on 2026-12-27 (a 512 GB machine) |

## Where the command is not taken

| The command | Warden | Why Warden's rule stands |
|---|---|---|
| No answer from a reporter: close after **10 days** | 14 days for a reproduction, 28 for other information | The 10-day rule was already in the command on 2026-10-23. The owner set 14 and 28 for Warden on 2026-11-11, which is newer |
| A review runs no tests and no mutants (owner, 2026-11-21) | The executor runs mutation checks on contributor PRs too | The owner ruled that for Warden on 2026-11-25, and Warden has an isolated executor that the command does not |
| Reviews post as the maintainer, "AI-assisted review by @trek-e", with approve or request changes | `COMMENT` reviews and a check run from the GitHub App | Decided for Warden on 2026-11-26. See the question below on the required approval |
| Up to four bugs, or three feature parts, at once | One item at a time | Not settled. The command's parallel work mostly waits for test machines, while Warden's items would share one model server. Question below |
| Memtrace first, CodeGraph and git as the fallback | The lookup provider is chosen by replay ([ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md)) | The owner said on 2026-11-11 that Memtrace belongs in the command and not in the docs |
| `gsd-test` on named test machines, hooks and their marker files, override tokens | Trusted executor, writer and ledger | One machine's tooling |
| Two fresh reviewers (code and security) plus a named list of passes | One review session; a panel is opt-in after the pilot | [ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md): an added pass must win on replay at the same budget. The command's set of passes is a good first arm |
| The run ends when no open issue carries `needs-triage`, arrivals included (owner, 2026-12-26) | A scan works on the queue it read at the start | Proposed in PRD §9: read the queue again before the scan ends. An item already started never sees new input |

## Questions only the owner can settle

They are listed with recommendations in the PRD, [section 12](../prd/0001-warden-of-the-gate.md#owner-decisions-from-the-research-reconciliation), under the commands heading.

## Things in the commands themselves that look wrong

Reported, not changed.

1. **review-open-prs, red CI.** `01-preconditions.md` item 6a says a failed check means "request changes, and HALT". Step 6 of the main file says to attribute the failure first and to post nothing when the base caused it. A PR that is red only because `next` is red gets the wrong answer if 6a is followed.
2. **feature-builder, scope.** Hard rule 3 says "nothing extra". Hard rule 7 says to fix every defect found in the current PR, also when it is older than the change.
3. **feature-builder, docs.** `04-build.md` says never to edit `docs/FEATURES.md`, and its example of `70-docs.json` names that file as the explanation page.
4. **review-open-prs, regenerate.** `10-regenerate.md` item 3 says "hard rule 3 does not apply" where it means rule 10, "a review runs no tests". Rule 3 is "never wait".
5. **bug-fixer.** `07-finish.md` names a `--limit` argument that the command does not have.
6. **Reporter silence.** triage-review closes at 10 days. Warden's published clocks say 14 and 28.

The rewrite of 2026-12-29 also changed the meaning of a few sentences in review-open-prs. That is a separate review and is not repeated here.
