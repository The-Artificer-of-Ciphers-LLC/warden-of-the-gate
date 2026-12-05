# Talk Research: "Fighting Slop" — Ankit Jain, Aviator

**Source:** AI Engineer Code Summit 2026 (San Francisco), Day 1, Tuesday 10 November 2026, 9:30 to 9:55 am, Workshop Room 1, listed on the official schedule as "One team's path to trusting AI generated code" (https://ai.engineer/code/2026/schedule). The AI Engineer channel's upload is titled "Fighting Slop"; third-party listings give about 23.5 minutes and a 2026-12-04 publication date (not confirmed from the YouTube page).
- Video: https://www.youtube.com/watch?v=Hs6nyeN5-bw
- Transcript: [sources/jain-fighting-slop-transcript.md](sources/jain-fighting-slop-transcript.md). No caption times could be read, so this note cites its segment labels **[S1]** to **[S13]**, which follow the speaker's own signposts.
- Speaker's own write-ups, read for this note: [How to Kill the Code Review](https://latent.space/p/reviews-dead/) (Latent Space, 2026-03-02); [I said code review was dead. Here's what I got wrong](https://www.aviator.co/blog/code-review-dead/) (2026-03-24); [How We Review 4x More AI Code Without Reading Every Line](https://dev.to/dailycontext/how-we-review-4x-more-ai-code-without-reading-every-line-d5j) (2026-11-11); [Aviator Verify docs](https://docs.aviator.co/verify/concepts/invariants).

**Speaker:** Ankit Jain, co-founder and CEO of Aviator. Aviator sells Verify, the product described in the last minute of the talk, and he opens by saying so. Every "you can do this yourself" in the talk is also a funnel to that product, and the numbers are from his own nine-engineer team.
**Researched:** 2026-12-04.
**Confidence:** HIGH for what the talk claims (full transcript read; auto-generated captions, one copy, no times). HIGH for the two cited studies (both papers read). LOW for the outcome numbers (4x, 2.1 days to 3.4 hours, fewer reverts): they come from one vendor's own team and no baseline method is given. MEDIUM for the carry-over to Warden: Aviator's setting is a team reviewing its own agents' PRs; Warden's is a maintainer-operated bot reviewing and fixing for a repository.

> **Status: PROPOSED.** Nothing here changes code. One new ADR is proposed ([ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md)). One PRD sentence (**[J]**, Retro) was added on 2026-12-04 as a proposal; the other proposed edits were not applied. See "Validation 2026-12-04" at the end.

---

## Why this talk matters to Warden now

Warden already holds the talk's two main conclusions, from other sources. A reviewer should not rely on reading the diff ([ADR 0015](../adr/0015-contract-review-human-gate.md), [TESTS-OVER-CODE-REVIEW](TESTS-OVER-CODE-REVIEW.md)), and the maintainer still needs to understand the code, so Warden offers attention classes ([ADR 0020](../adr/0020-review-attention-and-maintainer-understanding.md)). A different reviewer family should look at the same inputs ([ADR 0021](../adr/0021-cross-family-review-panel.md)). A rule should be written once and either checked or marked as judgment ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md)), and a fix is judged by frozen tests, mutation and holdout checks, not by a model ([ADR 0014](../adr/0014-frozen-acceptance-tests.md), [0016](../adr/0016-verification-loop-and-test-quality-evidence.md)). [The Tan talk](TALK-SLOP.md) already argues that a repeated correction belongs in an executable check, not in a prompt.

What is new is one mechanism the others do not give: **how a repository's recurring review comments become its checks**, with an owner, and how a model-judged rule is promoted to a deterministic one only after the two agree. Warden's maintainer dismisses a finding with a free-text reason (`dismiss-finding`, `packages/warden/src/writer/protocol.ts:12`, `src/state/model.ts:92-93`), Retro reads decisions, denials and escapes (`src/retro/gather.ts:10-20`), and the PRD lets Retro "propose changes to Warden's own prompts, defaults or configuration". Nothing reads the repository's own history of repeated human comments, and nothing carries a repository rule from "a model says so" to "a script says so".

---

## What the speaker claimed

1. Three things failed: an AI reviewer (mostly nice-to-haves, and human comments shifted to decisions), specs (they went stale, nobody corrected them, drift went unflagged), and a pre-PR self-review skill (better findings, still read the diff, findings lost with the session) [S2].
2. In a 2013 Microsoft study, 44% said review is for finding bugs and only 14% of comments were about bugs [S3]. Beyond 400 lines review quality drops (a 2006 study); a median PR "is over 600 lines" now [S3].
3. On one of his PRs, 14 threads: eight "bug threads" with one real bug, three repeated rules, two decisions. Two kinds of review comment: quality (correct, follows standards) and decisions; full automation misses the decisions [S4].
4. Six steps: Argue, Capture, Codify, Prove, Debate, Own [S5].
5. **Argue.** Before a PR exists, a coding agent and a review agent, possibly different models, argue with opposed goals (the coder holds its ground; the reviewer finds defects). Everything they disagree about is written down with what was decided: fixed, accepted risk, or follow-up in a separate change [S6].
6. **Capture.** Replace specs with intent (why) and acceptance criteria (behavior), taken from the coding session: each correction or answer is a criterion [S7].
7. **Codify.** Mine a year of review comments, classify, distil: out of 200 candidates, 64 rules. Each rule has what it checks, a scope, "verified by", provenance, and an owner ("if you don't have an owner ... this rule will become stale"). An agent converts a rule to a script, runs it in shadow beside the model, then promotes it. 19 of 64 became ast-grep-style deterministic checks, for example "every request call has a timeout" [S8].
8. **Prove.** Turn each acceptance criterion into a plan, start the app, drive it, capture evidence (screenshots, requests, responses, test runs, traces); humans judge that "the evidence looks correct" [S9].
9. **Debate.** Surface decisions per PR (settled, fixed, needs a human); the reviewer skims the settled, resolves the open, reopens any they disagree with. Decisions outlive the PR: analyze weekly, feed them back to agents as context, track follow-ups, and turn recurring ones into rules [S10].
10. **Own.** Models cannot own mistakes. Own the rules that verify the code, not the code; keep understanding of the system or accrue "context debt" [S11].
11. Results after a year: 4x PRs with nine engineers, median time to merge 2.1 days to 3.4 hours, fewer threads, fewer reverts, an audit trail of evidence [S12].
12. The first 90 days are the hardest: month one is double work, month two the rules start to work, month three intent and evidence are worth more to review than code [S12].
13. "Start tomorrow": mine your last 1,000 review comments, write the top 20 as checks, put them in CI [S13].

---

## Verification against primary sources

| Claim | Primary source and finding | Verdict |
|---|---|---|
| 44% say review is to find bugs; 14% of comments are bugs [S3] | Bacchelli and Bird, ICSE 2013 ([paper](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ICSE202013-codereview.pdf)): "finding defects" is the first motivation for 383 surveyed developers (44%); 78 of 570 comments in 200 CodeFlow threads (14%) were defect comments. | **Supported as numbers.** The authors call the sample possibly too small, and "code improvements" were the largest category (29%). |
| "Code review is not about finding bugs ... it's knowledge sharing" [S3] | The paper says finding defects "only tells part of the story" and that understanding is the main challenge; but only 12 of 570 comments (about 2%) were explicit knowledge transfer. | **Overstated.** The study supports "review does more than find bugs", not "review is not about bugs". ADR 0020 already cites the paper correctly. |
| Quality drops beyond 400 lines, "a study done back in 2006" [S3] | SmartBear/Cisco case study, May 2006: 2,500 reviews, 3.2M lines, 50 developers; conclusion "LOC under review should be under 200, not to exceed 400" ([PDF](https://static1.smartbear.co/support/media/resources/cc/book/code-review-cisco-case-study.pdf)). | **Supported, with caveats.** It is a vendor (SmartBear) case study, observational, and it assumes defect density is constant across review size (its footnote 5). Defects were counted from 300 sampled reviews, not the tool's own records. |
| "A median PR is over 600 lines" [S3] | Not an industry figure. His 2026-11-11 article gives it as Aviator's own median AI-generated PR, 640 lines. | **Self-reported, one team.** Not generalizable. |
| 64 rules from 200 candidates; 19 deterministic [S8] | Article: 11,400 comments became 212 candidate rules and 64 approved invariants; 19 run deterministically "in 0.3 seconds". | **Consistent across his own sources.** No independent check. The talk does not say what the shadow-agreement threshold was or on which PRs. |
| Rule fields: scope, verified by, provenance, owner [S8] | Aviator docs: each invariant has conditions (`file_path_glob`, `language`) and a source; non-manual sources produce drafts that an owner team, maintainer or admin must promote to active. | **Supported as product behavior.** Note the docs use an LLM selector to decide which eligible invariants "defensibly fit" a change; the talk does not mention this. |
| Results: 4x, 2.1 days to 3.4 hours, fewer reverts [S12] | The article adds "reverts per 100 PRs down 40%" and "human threads per PR 6.2 to 1.3", and says a human still signs off on every PR. | **Unverified, self-reported.** No baseline window, repository count or revert definition. The spoken talk gives only the first two numbers and says reverts "dropped". |
| Six-step framework [S5] | The slide deck of his earlier LeadDev talk (a PDF read for this note) has five headings (Argue, Capture, Codify, Debate, Own); "Prove" appears as a sixth step only in this talk and the Verify product. | **Minor inconsistency in his own framing**; no effect on the substance. |
| Session title and venue | Official schedule: "One team's path to trusting AI generated code", Nov 10, 9:30 to 9:55; YouTube title "Fighting Slop". | **Same talk by content and speaker; titles differ.** The video page was not read. |

Not verified in this pass: the YouTube page's own length and publication date; the shadow-agreement criterion; the revert and time-to-merge baselines; any independent evaluation of Aviator Verify's verdict accuracy (the product page's examples include an "AI fallback" verdict labelled with a confidence percentage). Aviator's marketing numbers (Faros AI figures on its page) were not traced to the Faros report.

---

## Each lesson against Warden's code and documents on main

| Talk idea | Warden today | Verdict |
|---|---|---|
| Argue before the PR (coder vs reviewer, written disagreements) | Review is a separate session; ADR 0021 opt-in panel of different families; the Implement loop is bounded by frozen tests (ADR 0014, 0016). Warden does not record per-PR "what was argued and settled" | **Partly covered.** Recording dispositions is an unmet small idea; see "Dispositions" below. Do not add a second adversarial agent: ADR 0021 and the Zechner evidence cover it. |
| Capture intent and acceptance criteria | Approved spec, the PR description states how ambiguous criteria were read (PRD §5 [R]), frozen acceptance tests (ADR 0014), behavior facet (ADR 0024) | **Covered.** Warden's criteria come from the approved issue, not from a chat session, which is safer. |
| Codify: repeated comments to rules with owner, scope, provenance | Promise checks (ADR 0023) are numeric, per repository, declared by hand. ADR 0028 writes Warden's own output rules once. No path from a repository's recurring maintainer comments to a repository check. | **Gap. Proposed as ADR 0032.** |
| Shadow then promote model rule to deterministic script | Shadow mode and replay exist for Warden itself (PRD §11, ADR 0022, 0027); the hidden-checks pilot promotes on 3 catches and 60 runs with no wrong check (ADR 0016). Nothing applies this to a repository rule | **Gap, same ADR.** The promotion bar reuses the ADR 0016 shape. |
| Prove: drive the app and capture evidence | Warden's executor runs checks and mutation; running a preview and driving a UI is outside the MVP and runs against ADR 0004's isolation limits | **Out of scope now.** Keep the idea that a criterion with no check is reported as uncovered, not passed (shown in Aviator's Excalidraw example); ADR 0016 already says "unsupported is never a pass". |
| Debate: surface decisions, keep them, feed them back | Decision cards (PRD and ADR 0015) for boundaries; ledger and ORDERS; dismissed findings carry a free-text reason | **Partly covered.** A fixed vocabulary for dismissal reasons would make Retro's override analysis countable. See below. |
| Own the rules, not the code | ADR 0020 says the opposite emphasis for understanding: the maintainer picks code to keep reading | **Do not adopt as stated.** Owning the checks is already how Warden's gates work; "stop reading the diff" conflicts with ADR 0015 and 0020 for boundary and attention-class paths. |
| Evidence as audit trail | Ledger, replay records, review provenance (`review.provenance` in `src/state/model.ts:89`) | **Covered.** |

### Dispositions (small, optional)

Aviator's docs list five waiver categories on a failed invariant: `false_positive`, `doesnt_apply`, `flaky`, `accepted_risk`, `fix_in_followup`. Warden's `/warden dismiss <fingerprint> [reason]` stores a free-text reason. A short, closed reason set would let Retro count why findings are overridden, which the PRD already wants ("findings maintainers overrode", PRD §5 Retro). The five names are Aviator's, and whether they fit is untested; this note proposes only that the owner decide.

---

## What not to take

- **"Stop reading the diff", "code must not be reviewed by humans".** The March essay's rule form; the talk softens it, and the article says a human still signs off on every PR. Warden's boundary classes and attention classes keep a human on the code that matters (ADR 0015, 0020).
- **An LLM that selects which invariants apply to a change.** Aviator's documentation does this. In Warden, authority and scope are set by configuration, never by a model's judgment (ADR 0008, 0010). If rules are adopted, applicability is a path or language condition, nothing else.
- **A model's confidence as a verdict.** Verify's product page shows an AI-fallback verdict labelled "92% confidence". ADR 0008 rules this out as a gate input.
- **The outcome numbers.** One vendor, nine engineers, no baseline. They are a reason to try the mechanism, not a target.
- **Throughput as the measure.** Median time to merge is the metric Warden's ADR 0018 weights below safety metrics.
- **Specs replaced by session capture.** Warden's criteria come from an approved issue or spec; a criterion invented mid-session by the author's own agent is the author grading itself (see ADR 0014).
- **The Verify product.** Not evaluated and not needed; the mechanism is small enough to build on Warden's own ledger.

---

## Proposed changes (not applied)

1. **New [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md)**: repeated maintainer review comments become proposed repository checks with an owner, and a model-judged check is promoted to deterministic only by replay agreement. Proposed, awaiting owner review.
2. **PRD §5 Retro (one sentence, not applied):** Retro may also list recurring maintainer comments and dismissed-finding reasons as candidate checks (see ADR 0032); it still only proposes.
3. **PRD §5 Review / `dismiss-finding` (optional, not applied):** replace the free-text `reason` with a short closed set plus optional text, so overrides can be counted. Needs an owner decision on the names.
4. **GLOSSARY (not applied):** "Repository check" (a rule a repository owns, with scope, verifier, provenance and an owner), if ADR 0032 is accepted.

## What could not be checked

The YouTube page (length, date, chapters); any independent measurement of Aviator Verify; the shadow-agreement criterion and the revert baseline; the Faros AI figures on Aviator's pages. The transcript is one auto-caption copy with no times.

## Validation 2026-12-04

Code references checked on `main` and still correct: `dismiss-finding` (`writer/protocol.ts:12`), the free-text `dismissed` reason (`state/model.ts:92-93`), `review.provenance`-style records (`state/model.ts:89`), and Retro's packet (`retro/gather.ts:10-20`), which holds decisions, denials, escapes and outcomes and no dismissed-finding reasons or repository comments. ADR 0016's pilot gate (3 confirmed catches, 60 runs, no wrong check) is as cited.

- **Proposal 1 (ADR 0032):** unchanged, still Proposed. Its step 1 (Retro's read-only candidate list) already matches the evidence; steps 2 and 3 rest on one vendor's account and stay behind the owner's question 1.
- **Proposal 2 (PRD Retro sentence):** applied as PRD section 5 **[J]**, consistent with ADR 0032 step 1 and with Retro still only proposing.
- **Proposal 3 (closed dismissal reasons):** not applied to the PRD. The five names are Aviator's and untested here, and a PRD edit would pre-empt ADR 0032's question 3, which already asks the owner. Left as that question.
- **Proposal 4 (GLOSSARY "Repository check"):** rejected for now. ADR 0032 is Proposed, and the GLOSSARY carries none of the other Proposed-only terms (promise checks, rule table, graph lookup); add it when the ADR is accepted.
