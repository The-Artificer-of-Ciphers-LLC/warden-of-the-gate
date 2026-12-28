# Video AM5A4yig7UY: Fink (IBM), "How Does Medallion Architecture Deliver Real-Time Data to AI Agents?"

**Domain:** whether what Warden decides on is still true when it acts, and how raw records become something a session or a report can use.
**Researched:** 2026-12-28, against `main` at `1d6f90f`, at the owner's request ("research https://www.youtube.com/watch?v=AM5A4yig7UY - pull the transcript if possible, add to our research and update any ADR or PRDs with ideas that are valid for us").
**Confidence:** HIGH that the video says what is recorded here (whole transcript read). LOW as evidence for Warden: it is a vendor explainer about data platforms, with one invented example and no measurements. The measurements below come from other sources and from one count made for this note.

## Source

| Item | Fact |
|---|---|
| Video | https://www.youtube.com/watch?v=AM5A4yig7UY, IBM Technology, 8:01, published 2026-12-27 |
| Speaker | Shelby Fink, IBM |
| Transcript | Read whole through a page reader on the video's address. The description says AI was used to make it. It is not stored in the repository |
| Not seen | The pictures and the linked IBM page |

## What the video says

Times are the chapters in the description.

1. **Agents act the moment something changes** (0:42). People used to look at reports now and then, so data could lag. An agent acts on it at once.
2. **Data is refined in three layers** (1:27). Bronze is the raw record. Silver is cleaned and joined with what is known about it. Gold is ready for one use.
3. **The layers don't cause the delay; the scheduled jobs between them do** (2:13, 4:30).
4. **A fast decision on old data is still wrong** (2:41), and "a more capable model doesn't close that information gap" (3:18). The example is a fraud assistant that can't see a charge made five minutes ago.
5. **Handing over the raw data is no fix either** (3:18). It leaves the joining and interpreting undone.
6. **Process what changed, don't rebuild everything** (2:41).
7. **Check quality and access all along the way, not afterwards** (5:20).
8. **Ask how current the data must be for each decision** (6:08). A daily report and a live fraud case need different answers.

Databricks describes the three layers the same way, and adds a point the video only touches: the raw layer keeps every record, so that the later layers can be built again and audited ([Databricks](https://docs.databricks.com/aws/en/lakehouse/medallion)).

## What the measurements add

1. **Old and new side by side mislead a model; dates fix most of it.** Given the current version of a fact followed by outdated ones, two open models answered 32.7% and 68.4% of questions right. With the year shown on each they answered 98.3% and 95.7% ([arXiv 2611.19752](https://arxiv.org/html/2611.19752v1), preprint; facts about people, not code).
2. **Stored know-how goes stale when the environment changes.** After changes to a web interface, 23% to 26% of an agent's stored notes were judged out of date. The drop in what the notes were worth is not statistically clear: both intervals include zero ([arXiv 2612.11614](https://arxiv.org/html/2612.11614v1), preprint).
3. **A clean merge can still break.** Over 5,355 merges in Git, Perl 5 and Voldemort, 1% merged cleanly as text and then failed to build, and 6% failed a test ([Brun et al., 2013](https://homes.cs.washington.edu/~mernst/pubs/vc-conflicts-tse2013.pdf)).
4. **The branch under a pull request nearly always moves.** Counted for this note on the pilot repository (`open-gsd/gsd-core`), for the last 300 squash merges to `next` (2026-12-04 to 2026-12-27): 249 (83%) were behind `next` when they merged. In 125 (42%), a file the pull request changed had also changed on `next` in the meantime. In 50 of those it was a script or source file and not only a document, a test list or a generated file. This says how often the question comes up. It doesn't say that anything broke, and it counts from when the pull request last took in `next`, not from its review.

## Set against Warden

| Idea | Warden today |
|---|---|
| Know what changed before acting | Mostly built. Triage is bound to the issue's revision, review to the head commit, approval to a digest, and the writer reads the item again before each effect (PRD §4, [ADR 0012](../adr/0012-serialized-actions-state-writer.md)). **Gap:** the base branch |
| Refine in layers | Built in parts: raw transcripts, then validated results in the ledger, then packets and cards. PRD §3 [R] already says state comes from validated records and never from Warden's own prose. **Gap:** [ADR 0039](../adr/0039-dreaming-an-optional-self-improvement-loop.md) doesn't say which layer a dream run reads |
| Process only what changed | Built for review: the same change is not reviewed twice, and a new head gets a delta review. **Gap:** a dream run reads "a window of past runs", so an outcome that arrives after the window is missed |
| Current beside outdated | Covered. Every earlier decision a session is shown carries its date, and an answer that cites an unknown one is rejected ([`prior.ts`](../../packages/warden/src/retro/prior.ts)) |
| Check all along the way | Covered. Records are redacted when written, results are validated before they count, outgoing text is checked before posting |
| How current, per decision | Covered as a rule, by binding to a revision and not to an age. **Gap:** nothing counts how often a result is thrown away because its input moved |

**What was found about the base branch.** PRD §3 says an automatic merge needs "current base context" checked. When the base has moved, review says that "a compatibility assessment is pending" ([`slice.ts`](../../packages/warden/src/review/slice.ts)). Nothing carries that assessment out. The merge gate looks at the base only where the repository's own rules require an up-to-date branch ([`gates.ts`](../../packages/warden/src/merge/gates.ts)). This repository has that rule; not every repository does.

Review also notices a moved base by comparing GitHub's `base.sha` on the pull request, and that field can lag. On 2026-12-28, pull request 370 here still showed `54af04a` while it was 26 commits behind `main`. The gate's own reading, a comparison with the branch, was right. No live merge has gone through this path: Warden runs in shadow mode.

## What Warden takes

All proposed. None adds a gate, a limit or a schedule.

| # | Point | Where |
|---|---|---|
| 1 | At each merge decision, compare the reviewed base with the branch and record what moved | Amendment to [ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md); PRD §3, §11, §12 |
| 2 | Count results refused because their input moved, by task and by what moved | Amendment to [ADR 0012](../adr/0012-serialized-actions-state-writer.md); PRD §11 |
| 3 | A dream run reads checked records, takes a late outcome as new, and never builds on its own earlier findings | Amendment to [ADR 0039](../adr/0039-dreaming-an-optional-self-improvement-loop.md) |
| 4 | A purge says which of the raw records it removes still wait for an outcome | Same amendment |

## Not taken

- **Streaming.** Warden's work is triage, review and merging. Each reads its input when it starts and checks it again before it acts, and that catches a change however late it is noticed. A stream would add an always-on service, which [ADR 0012](../adr/0012-serialized-actions-state-writer.md) avoids on purpose.
- **An age limit on data ("no older than five minutes").** Warden asks whether the input is still the same, not how old it is. A limit in minutes would also be one nobody has measured.
- **A lakehouse, a streamhouse or any IBM product.** The volumes are small, and solo use must not need a data platform.
- **The names bronze, silver and gold.** The records already have names.
- **A context store that holds merged facts about each item.** The [Fraser note](TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md) weighed it and left it unbuilt until a measurement asks for it. This video gives none.
