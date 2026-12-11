# Video research: "Ship More as a Team of One with Kiro Crew", Doug Clauson (AWS, Kiro)

**Confidence:** HIGH for what the talk says (full machine transcript read). MEDIUM that the transcript is of this exact upload (see "Source"). LOW as evidence for Warden: the talk is a vendor team describing its own practice, gives no defect, quality or cost data, and every figure about its own team is the speaker's claim. Two public-repository checks below raise confidence in some of the claims.

> **Status: evidence only.** No decided text, status or number was changed. The additions in the PRD and ADRs are marked 2026-12-11 and point here.

## Source

- **Video:** https://youtu.be/dhlpFrzDyoU. Title, channel and author were read from YouTube's oEmbed endpoint on 2026-12-11: title "Ship More as a Team of One with Kiro Crew — Doug Clauson, Kiro", channel "AI Engineer". The video was not played and no browser was used.
- **Where the text came from:** the conference's own transcript file for this talk, https://ai.engineer/api/code/reading-download/transcripts/doug-clauson.md (talk page: https://ai.engineer/code/2026/talks/doug-clauson). It is a machine-generated transcript with recognition errors, taken from the day-2 livestream recording (https://www.youtube.com/watch?v=y9JtCCZP2MQ), where the talk runs from 3:23:23 to 3:41:37. Timestamps below use that livestream clock.
- **Why it is accepted:** title, speaker and topic match the oEmbed data exactly. The agent did not confirm that video id dhlpFrzDyoU is the same recording as the livestream; it is most likely the single-talk upload, which is unverified. The talk page dates the talk 12 November 2026 (AI Engineer CODE 2026).
- **Not stored:** the transcript is not copied into the repository.
- **Speaker:** Doug Clauson, product manager on Kiro at AWS (named as Principal Product Manager on the conference page). Kiro is AWS's product, and Kiro Crew is the product the talk is about, so the talk is also a product pitch (it ends with a workshop and a free trial).

## What the talk claims

Timestamps are livestream clock. Each claim is the speaker's unless the verification table says otherwise.

1. **Bolting AI onto an old process gives small gains** [3:23:51-3:24:25]. Teams first saw 10 to 20 percent. They sped up only code generation, and the rest of the process ran as before.
2. **A study of changed ways of working** [3:24:29-3:25:05]. In Amazon Stores, teams that changed how they worked got a median 4.5x on normalized velocity against their own history, some above 10x, and many went slower first.
3. **Origin and size of Kiro Crew** [3:27:13-3:28:30]. Open source; grew from an internal Amazon tool said to have reached about 40,000 internal developers in two months; shipped externally on 4 August; about 16,500 PRs merged since, over 3,000 in one week; a very small team plus contributors inside and outside Amazon.
4. **PR count is not the goal** [3:29:00-3:30:00]. The team cares about how many agent sessions one developer can run at once. About one PR in ten is a feature; the rest are tests, small fixes to shipped work and bug fixes. He says this is not one-size-fits-all.
5. **Five stages** [3:30:15-3:34:20]. One session per person; parallel sessions; memory and schedules plus remote always-on machines (10 to 20 sessions); an assembly-line pipeline (20 to 40); then an orchestrating agent ("Ultra Mode", still a developer preview) that sets the goal, starts work, watches and unsticks (50 or more). The common limit was the human acting as the feedback loop. He sees the next wall in orchestrators working with other orchestrators, and in governance and guardrails.
6. **Confidence comes from tests, not from reading code** [3:34:35-3:35:29]. About 20 percent of the team's time goes to testing.
7. **Reviews must converge** [3:35:35-3:36:36]. A review agent whose every comment had to be fixed never settled: each push brought new comments and comments on fixed code. The team now sorts findings into blocking (for example, breaks the build) and non-blocking (for example, a variable name), and lets the second kind pass.
8. **Review structure** [3:36:38-3:37:57]. A fast first gate on layout; then six reviewers: two code reviewers from different model families (to avoid a model blind spot), a design review ("does it have the right shape", for example an unneeded second cache), a first-principles review ("is it the real problem"), a UX review (for example, will a user know what an error message asks of them), and a security review. Each votes yes or no; all green goes to merge; otherwise a "prepare PR" skill in the repository tries to resolve the issues.
9. **The record, not the code** [3:37:57-3:38:17]. The team stopped reviewing code long ago and owns the review record: did the process run as expected, did it give the wanted result; if not, fix the process.
10. **Teach agents to subtract** [3:38:17-3:38:59]. A specific role removes code to prevent over-engineering. Saying yes to everything on the roadmap has become cheap and risks losing the product's shape.
11. **Merge is not the last check** [3:38:59-3:39:35]. A release gate installs and runs the product and checks core flows before release; security checks run every hour and every day (an application security review), and a pen-test agent is always on.

## Checked against other sources, and what is the speaker's claim only

| Claim | Result | Source |
|---|---|---|
| Median 4.5x, some above 10x (2) | **Partly confirmed.** The figure comes from an AWS post by Swami Sivasubramanian, 10 June 2026, not from the speaker's own post (he reshared it). It says the median 4.5x is for the 25 of more than 50 teams that adopted both new tools and new practices, and it measures "features deployed per sprint", normalized against each team's history. The talk says "development velocity". Method, selection of teams and data are not published there. It is a vendor self-report. | https://aws.amazon.com/blogs/machine-learning/how-frontier-teams-are-reinventing-ai-native-development/ |
| Open source, shipped 4 August (3) | **Confirmed.** Launch post dated 4 August 2026 with the repository link; the repository's licence is Apache-2.0. | https://kiro.dev/blog/introducing-kiro-crew/ ; GitHub API for kirodotdev/kirocrew |
| PR volume (3) | **Consistent.** GitHub search for merged PRs in kirodotdev/kirocrew, run 2026-12-11: 17,595 merged from 4 Aug to 12 Nov (talk: about 16,500; the repository was created 16 July, so a different window), 3,349 merged in 2 to 8 Nov and 3,009 in 5 to 11 Nov (talk: over 3,000 in a week). Merged-PR counts say nothing about quality, and the agent did not check how many were by bots. | GitHub search API, repository above |
| 1,000 PRs in one week, small team | **Confirmed in part.** An earlier Kiro engineering post (18 September 2026) reports 1,000 merged PRs in seven days, three full-time engineers and nearly 500 community contributors. It does not describe reviewers, blocking rules or a release gate. | https://kiro.dev/blog/software-factory-1000-prs/ |
| Reviewers in two model families, a first-principles review, UX review, security-scope review, design review, human override (8) | **Partly confirmed by file names.** The repository holds review prompt files named for a GPT reviewer and an Opus reviewer, a first-principles prompt, a security-scope prompt, and workflows named design-review, ux-review and ai-review-human-override. The agent read the contents of three prompt files only. | https://github.com/kirodotdev/kirocrew (`.github/review-prompts/`, `.github/workflows/`) |
| Blocking versus non-blocking (7) | **Confirmed in a different form.** The reviewer prompt the agent read has one bar for blocking: the reviewer must name a concrete trigger, the call path to the changed line, and the wrong outcome. A maybe is not reported and not downgraded. A preference or wording point is not a defect and goes at most into a notes line. There is a separate prompt file for rounds: a finding that a maintainer already ruled on must not be raised again, and a ruling covers the same instance and variants its reason covers, but not a separate defect elsewhere. A deferred security or data-loss defect is raised again each round. A "push budget" file asks for a list of every other site of the same root cause after repeated blocked pushes. The talk's two-class description is therefore a simplification of this. | `.github/review-prompts/` in the repository above |
| Tests as the source of confidence, about 20 percent of time on tests (6) | Speaker's claim only. Not checked. | none |
| Six reviewers vote, all green merges, a "prepare PR" skill fixes the rest (8) | Speaker's claim only for the merge rule. A search of the repository file paths for a prepare-PR skill found none. | none |
| Stopped reviewing code; the review record is the responsibility (9) | Speaker's claim only. No data on understanding, escaped defects or review-process faults is given. | none |
| Release gate, hourly and daily security checks, always-on pen test (11) | Speaker's claim only. The repository has release and security workflows, which the agent did not read. | none |
| 50 or more sessions per developer; 40,000 internal developers; one PR in ten is a feature (3 to 5) | Speaker's claim only. | none |
| Role that subtracts code (10) | Speaker's claim only. | none |

## What each finding means for Warden

Warden is a maintainer-controlled review and merge agent for one repository, not a code-writing factory at this scale, so most of the talk is about a different problem. Four points bear on stated decisions.

1. **Review that never converges is a known failure, and the Kiro Crew team reports fixing it with a fixed bar for what blocks.** Warden already decided that nits block by default ([PRD §3, §12 row on nits](../prd/0001-warden-of-the-gate.md); [ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md)) and that a finding is a finding in any round. Those rulings stand. The evidence is that a team with a different rule reports that blocking on everything cost them endless rounds. It fits ADR 0032 (repeated comments become owned checks) and the replay measure already planned (rework cycles per factory PR, findings per review). **Proposal for the owner, not applied:** when the pilot ledger exists, report how many rework cycles were caused only by nit or minor findings, so the nit ruling can be checked against Warden's own data. No default changes.
2. **A repository-style rule for repeated rounds exists in public.** The round-convergence and push-budget prompts are close to Warden's maintainer-dismiss rule ("a dismissed finding stays dismissed until its code changes") and to the fingerprint rule in PRD §5 Review. The one idea Warden does not state is asking, after repeated blocked rounds, for every other site of the same root cause in one go. **Proposal:** try it as a replay arm for Review and Rework beside the ADR 0032 arm. It is only a candidate.
3. **A post-merge check outside CI is proposed by the speaker.** Installing the product and running its core flows after merge is a repository check. PRD §5 Sweep [V] already records the merge branch's own checks against the PR's cohort; a repository that adds such a smoke check gets it through that record with no Warden change. Not applied.
4. **The talk argues against reading code; Warden decided to keep the maintainer reading chosen code** ([ADR 0020](../adr/0020-review-attention-and-maintainer-understanding.md)). The talk gives no evidence on loss of understanding either way, so it neither supports nor weakens ADR 0020. Its own caveat (not one-size-fits-all) applies.

Smaller points, no change:

- **Tests as the source of confidence** matches [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md) and [Tests over code review](TESTS-OVER-CODE-REVIEW.md); the 20 percent figure is unverified and is not a Warden number.
- **Two reviewers from different families** matches [ADR 0021](../adr/0021-cross-family-review-panel.md)'s opt-in panel. ADR 0021 already records the owner's ruling that a fresh same-model session is a new reviewer and that agreement never approves a merge. The talk's reason (a model blind spot) is the same as the one ADR 0021 cites from research; it adds no measurement.
- **Removing code / "overbuilt is a bug"** matches the decided PRD §5 Review [P] ruling. The talk's roadmap point (saying yes is cheap) matches the PRD's rule that scope needs maintainer approval.
- **Merged-PR counts and sessions per developer** are throughput measures. The PRD already says lines of code and the auto-merge rate are not targets; the same applies here, and the repository's own figures show PR counts do not carry a quality measure.
- **Orchestrator over agents, memory, schedules, remote machines** describe how a team drives many writer sessions. Warden's own loop is Sweep-driven and ledger-based ([ADR 0012](../adr/0012-serialized-actions-state-writer.md), [ADR 0026](../adr/0026-external-dispatch-for-sweep.md)); nothing here changes the MVP plan (`docs/backlog/MVP-PLAN-2026-12-09.md`). No backlog item is proposed.

## Not verified

- That video id dhlpFrzDyoU is the same recording as the livestream the transcript was cut from.
- Every internal figure about the Kiro Crew team except those in the table marked consistent or confirmed.
- The contents of the review workflows and the "prepare PR" skill; the review prompts were read only in part.
- Whether the 4.5x study selected its teams in a way that favours the result.
