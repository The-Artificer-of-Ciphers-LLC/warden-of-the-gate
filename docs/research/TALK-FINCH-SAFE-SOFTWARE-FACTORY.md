# Finch, "Building a Safe Software Factory" (AI Engineer, Sonar)

**Domain:** What layers of verification a software factory needs around the merge decision, and where humans stay in it.
**Researched:** 2026-12-10, against `main` at `2166bc3`. Sources: the video page for `c3Zw3I_aowU` (title, channel, length, description, chapter list) and its auto-generated captions, both read through Exa's page reader on the video URL ([cleaned transcript](sources/finch-safe-software-factory-transcript.md)); Sonar's press release and blog posts on buying Gitar (21 May 2026); GitHub's documentation for dependency review and push protection; and the pilot repository's workflows (`open-gsd/gsd-core`, default branch `next`, shallow clone on 2026-12-10).
**Confidence:** HIGH that the talk says what is recorded here. LOW as evidence for Warden: it is a vendor's framework for its own product, with no numbers, no study and no example from a real repository. Nothing below rests on it alone.

> **Transcript quality.** The captions are complete and readable. Two names were misheard ("Guitar" for Gitar, "Tarek" for Tariq) and fixed in the copy. The slides were not seen. Segment labels [C1] to [C8] follow the eight chapters in the description.
>
> **Times.** The copy of the captions used for the first version had no caption times. Times were added on 2026-12-11 from the conference's timestamped transcript of the livestream recording, <https://ai.engineer/api/code/reading-download/transcripts/andrew-finch.md> (recording `ZZ19zhYnDKY`). They are livestream clock (the talk runs about 3:10:06 to 3:24:30 on it), not times in the single-talk upload `c3Zw3I_aowU`, and are written `LS h:mm:ss`. Each range is where the transcript says the point, rounded to its caption lines. The chapter boundaries are not in that transcript, so the [C1] to [C8] labels have no times of their own; the ranges sit on the claims. A point not found in that transcript is listed under "Not located" at the end.

## Who and what

| Fact | Source |
|---|---|
| Title "Building a Safe Software Factory"; speaker Andrew Finch, staff software engineer at Sonar, working on Gitar ("Sonar's AI code review product"); channel AI Engineer; 14:39. | Video page; [C1]; speaker, employer and product said at LS 03:10:12 to 03:10:36 |
| Sonar bought Gitar on 21 May 2026. Gitar reviews pull requests, diagnoses CI failures and "commits fixes, without waiting for a human to intervene"; Sonar sells it beside SonarQube. | [Press release](https://www.sonarsource.com/company/press-releases/sonar-acquires-gitar/); [CEO's post](https://www.sonarsource.com/blog/welcoming-gitar-to-sonar/) |
| Description: four loops (pull request checks, verification after deployment, continuous maintenance, shared knowledge); AI code review and evidence guide merge decisions and low-risk automation; engineers stay responsible for risky changes, incidents, architecture and product intent. | Video description; in the talk, the four loops are named at LS 03:14:29 to 03:14:54 and the human roles at LS 03:22:47 to 03:24:10 |

## The speaker's claims, and what each rests on

Labels: **verified** = checked against a primary source; **speaker's claim** = his framing, not independently checkable; **unverified** = could not be checked.

### 1. Automation follows the bottleneck [C2] (LS 03:12:28 to 03:14:29)

- Coding agents moved the bottleneck from writing code to review; AI is now arriving at every step (monitoring, deploys, rollouts, triage, planning) (LS 03:12:28 to 03:13:25). **Speaker's claim**, the same premise as Warden's PRD §1.
- "Code is abundant, confidence is not", attributed to Sonar's CEO (LS 03:13:54 to 03:14:01). **Unverified**: not in the press release or the CEO's post read here. A trade-press interview with the same CEO says the opposite of what a reader might infer about AI review as a gate: "you can run the AI code review a dozen times and get a dozen different results. It's not auditable" ([BankInfoSecurity, 2026-05-27](https://www.bankinfosecurity.com/sonar-acquires-gitar-to-eliminate-ai-code-review-gaps-a-31798)). That matches Warden's rule that a model's verdict is one layer and never the authority (ADR 0008).
- Safety comes from "defense in depth ... adding more loops" (LS 03:14:17 to 03:14:26). **Speaker's claim.**

### 2. Loop one: pull request checks [C3] (LS 03:14:57 to 03:18:04)

Catching a problem before merge is cheaper than after, so widen review past tests and code review (LS 03:15:34 to 03:15:53). His list, each a **speaker's claim** about what a team "could do", none with a result:

| His check | What he says it does |
|---|---|
| AI code review, static analysis | as named (LS 03:15:53 to 03:16:03) |
| Functional validation | "look at what the ticket asks for and see if the PR actually addresses those things" (LS 03:16:03 to 03:16:12) |
| Team rules | coding conventions and best practices the team sets (LS 03:16:15 to 03:16:30) |
| Knowledge | company documentation and lessons from past reviews and past outages (LS 03:16:30 to 03:16:43) |
| Cross-repo checks | whether the PR breaks something in another repository (LS 03:16:43 to 03:16:52) |
| Cross-PR analysis | "look at all the other open PRs ... see if there's anything in this PR that conflicts with one of those" (LS 03:16:56 to 03:17:07) |
| Security review | vulnerabilities, secrets, dependencies (LS 03:17:10 to 03:17:14) |
| End-to-end testing | for a web app, open it in a browser and click around (LS 03:17:17 to 03:17:22) |
| Risk assessment | compute the blast radius, sort into low, medium or high, and use that to decide "if this is a PR that a human even needs to look at at all" (LS 03:17:27 to 03:17:45) |

Every pushed fix reruns these "at least in some degree" (LS 03:17:53 to 03:18:00).

### 3. Gate the merge on evidence [C4] (LS 03:18:04 to 03:19:17)

- Gate the merge not on "the fact that a test ran or that it passed, but on the evidence": the review findings, quality-gate results, vulnerabilities and risk level, checked against criteria the team sets (LS 03:18:04 to 03:18:35), and recorded on the PR (LS 03:18:35 to 03:18:41). **Speaker's claim**, and established practice (it is what required status checks and Warden's check run already do).
- Teams that do this well turn on automatic merge blocking, then auto-approve for low-risk changes, then auto-merge for low-risk approved PRs (LS 03:18:44 to 03:19:17). **Speaker's claim**; no team, rate or error figure is given.

### 4. Loop two: verification after deployment [C5] (LS 03:19:22 to 03:20:24)

- Read production logs, traces and metrics to see whether the change behaves as expected; agents widen or roll back a rollout or turn a flag off; AI watches alerts and helps find the cause of outages. He says this loop is "very much in its early stages" (LS 03:19:27 to 03:19:36). **Speaker's claim.**

### 5. Loop three: continuous maintenance [C6] (LS 03:20:24 to 03:21:33)

- On a schedule, scan the whole codebase with the same checks as the PR loop and open remediation PRs. It catches what a PR gate cannot: a rule added after the code merged, a vulnerability published after it merged, and slow drift (duplication, complexity) invisible in one PR (LS 03:20:39 to 03:21:28). **Speaker's claim.**
- The pilot repository shows the second case is real. `scripts/npm-audit-baseline.cjs` in `open-gsd/gsd-core` (issue #4196, read 2026-12-10) records that a PR passed the advisory gate at merge and failed it about 15 minutes later on the same commit because a new advisory was published; the gate was changed to block only advisories a PR introduces. **Verified** (the script's header comment). So an advisory published after merge is, by design, not the PR gate's job there.

### 6. Loop four: shared knowledge [C7] (LS 03:21:33 to 03:22:47)

- Collect documentation, specs, business decisions and lessons from past reviews and outages, curate it, and feed it to every agent. Coding agents given it "can probably do a better job the first time ... fewer review laps" (LS 03:22:25 to 03:22:42). **Speaker's claim**, no measurement.

### 7. "Dim, not dark" [C8] (LS 03:22:47 to 03:24:28)

- Not a dark factory "right now" (LS 03:22:47 to 03:23:12). Humans audit risky code, verify the evidence, handle exceptions (rollbacks, incidents), review architecture ("Agents are not very good at this yet", LS 03:23:37 to 03:23:43), supply the why (product intent, trade-offs, business decisions) and engineer the factory itself (LS 03:23:20 to 03:24:10). **Speaker's claim.**

## Checked against GitHub's documentation

| Point | Source | Result |
|---|---|---|
| A dependency diff with vulnerability data between two commits is available without a third-party tool | [About dependency review](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-dependency-review) | **Verified.** The dependency review REST API compares base and head and reports known vulnerabilities in added or updated dependencies; the action fails by default on a vulnerable package. Available on public repositories and on private ones with Code Security. Whether Warden's App installation token can call it is not tested here. |
| Secrets can be stopped at push time | [Push protection](https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection) | **Verified.** Push protection for users is on by default for public repositories; per-repository push protection needs Secret Protection and is off by default. |

## Against Warden's PRD and ADRs on `main`

| Talk idea | Warden today | Verdict |
|---|---|---|
| Review is the new bottleneck | PRD §1 (the pilot's ~72 open PRs) | Already held. |
| AI review plus static analysis | PRD §5 Review; §7 static-first ladder | Already held. |
| Functional validation against the ticket | PRD §5 Review **[T]**: reads the contract first (spec or issue, acceptance criteria, test diff); spec gaps route to `needs-decision`; frozen acceptance tests (ADR 0014) | Already held, and stronger: the acceptance tests are written and frozen before the fix. |
| Team rules | `.github/ORDERS.yaml`, ADR 0010; recurring comments become owned checks (ADR 0032) | Already held. |
| Knowledge from past reviews and outages | Decision corpus (PRD §8); Retro inputs (escaped defects, overrides); ADR 0032 candidates | Partly held. Knowledge reaches Review and Retro. Whether an activated check is stated to Implement before it writes is not specified: ADR 0032 says Implement is "unchanged until a check is activated" and stops there. **Gap 3.** |
| Cross-repo checks | One repository per instance; cross-repository orchestration deferred (PRD §2) | Out of MVP scope; public interfaces are a boundary class, so a change that could break a consumer already reaches the maintainer. No change. |
| Cross-PR analysis | Nothing. Review sees base and head; §3 gate 5 checks the current base for invalidation after another PR merges; Intake flags possible duplicate issues. No code lists other open PRs that change the same files (searched `packages/warden/src` for overlap and conflict on 2026-12-10). | **Gap 1.** |
| Security review | Secrets paths and new or major dependencies are boundary classes (§3); outgoing comments are checked for credential-like strings; required GitHub checks gate merge. The pilot's own CI runs a secret scan, an npm integrity gate and an advisory diff (`security-scan.yml`, `test.yml`). | Covered for the pilot through its required checks. A repository with none gets nothing from Warden itself; see the question below. |
| End-to-end testing | §7 behavioral checks; frozen acceptance tests | Covered as far as the pilot needs (a CLI, not a web app). |
| Risk tiers decide whether a human looks | §3: door type set by configured boundary classes, never by a model's judgment; ADR 0015 amendment ([Friedman](TALK-FRIEDMAN-SHOULD-THIS-MERGE.md)) labels a model's blast radius as a claim | Warden deliberately differs, as recorded for Friedman. Not taken again. |
| Rerun on every pushed fix | §5 Review delta review on a new head; findings revalidated | Already held. |
| Gate on evidence, recorded on the PR | §3 eligible auto-merge gates; Warden's own check run on the reviewed head; executor records, not model prose (§5 Implement **[T]**) | Already held. |
| Auto-approve low-risk PRs | Owner ruling 2026-11-26: on contributor PRs Warden posts only `COMMENT` reviews and never approves; an App cannot approve its own PR | Warden deliberately differs. Not taken. |
| Post-deploy verification | Warden does not deploy; publishing, releases and deploys are the "external effects" boundary class (§3) | Out of scope. The part that is in scope is the branch the PR merged into: **Gap 2.** |
| Scheduled whole-codebase scan | Retro looks across the window's factory merges for drift (owner ruling 2026-11-24); a new static rule is a ratchet with a recorded baseline (§7 **[R]**, **[G]**); automation-origin dependency and CVE fixes merge through §3 | Mostly held. Two holes stay open: an advisory with no fix PR, and a ratchet baseline that only shrinks if someone files work for it. Questions below, nothing added. |
| Humans: risky code, evidence, exceptions, architecture, intent | Boundary classes floor at a maintainer decision with a proposed design (ADR 0015); attention classes (ADR 0020); acceptance criteria need approval | Already held. His "verify the evidence" supports the held Retro sample of auto-merged work (PRD §2 deferred row, "hold for now"); that ruling is not reopened here. |

## Gaps, and what is proposed

All three are **proposed working drafts** (alpha rule, owner 2026-12-05). None adds a gate, a cap or a limit; each is shown, recorded or measured.

1. **Other open PRs that change the same files** ([ADR 0015](../adr/0015-contract-review-human-gate.md) amendment 2026-12-10; PRD §5 Review **[V]**). Warden lists, from GitHub's own PR file lists, the other open PRs that change any file the reviewed PR changes, on the card, in the check run summary and in the Review packet. Implement checks the same list before it starts a factory PR. It is derived reach, like the boundary block of the Friedman amendment: shown, never a gate, and "unavailable" when the list could not be read. Basis: the talk names it; the pilot has dozens of open PRs; the only conflict Warden sees today is the one GitHub reports after a merge.
2. **The merge branch's own checks after a Warden merge** ([ADR 0018](../adr/0018-measured-not-estimated.md) amendment 2026-12-10; PRD §5 Sweep **[V]**). Sweep records the result of the repository's checks on the merge commit of each PR Warden merged, against that PR's cohort. A failure is a post-merge failure on the cohort, routed to Retro and shown on `warden status`; Warden never reverts on it. Basis: the talk's loop two, narrowed to what Warden touches; on the pilot, `test.yml` runs on push to `next`, so the signal exists.
3. **Activated checks stated to Implement and Rework before they write** ([ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) amendment 2026-12-10). A replay arm, not a default: with and without the activated checks' rule text and verifier commands in the Implement and Rework packet, compared on rework cycles per factory PR and findings per review on the cases both pass (PRD §11 **[H]**). Basis: the talk's "fewer review laps" claim, which is unmeasured; the arm measures it.

Questions for the owner, recorded in PRD §12 and nowhere applied:

- Should Sweep list open Dependabot alerts that have no open fix PR, as items for Triage? It needs the App to read Dependabot alerts, which is a permission change (§3).
- Should Retro propose issues that shrink a ratchet baseline (one rule, a few paths each), so the baseline does shrink? Today no task owns that work: factory work does not fix unrelated baseline violations as a side effect (PRD §7 **[R]**).
- For a repository with no dependency or secret check of its own, should Warden read GitHub's dependency review API for the reviewed head as evidence? GSD Core already runs its own, so this matters only for adoption by other repositories.

## What not to take

- **A model's low, medium or high risk as the gate for human attention.** Already ruled out (ADR 0008, ADR 0015, PRD §3); the Friedman note records why.
- **Auto-approve.** Contrary to the 2026-11-26 owner ruling.
- **Agents that widen or roll back rollouts, or act on production alerts.** Warden has no deploy authority; external effects are a boundary class.
- **A dark factory.** The speaker does not claim one either.
- **The talk as evidence of effect.** It names checks a team "could" run and shows none running.

## What could not be checked

- The slides and the diagram of the four loops.
- The CEO quote "code is abundant, confidence is not".
- Any outcome for any team using the loops he describes, including Sonar's own.

## Not located

- The length "14:39" and the chapter list: video-page data, not in the transcript of the livestream recording (it has no chapter boundaries).
- The sentence "commits fixes, without waiting for a human to intervene" and the Gitar acquisition: from Sonar's press release and blog, not part of the talk.
- Wording of the video description, as such. The topics it lists are in the talk and are timed above.
- The slides and the diagram of the four loops (a transcript carries speech only).
