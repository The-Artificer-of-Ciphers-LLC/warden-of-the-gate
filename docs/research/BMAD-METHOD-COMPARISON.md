# BMAD-METHOD 7.3 against Warden: review order, checked findings, coverage and traceability

**Domain:** what BMAD-METHOD does in review and in following a requirement to its proof, and what Warden could take from it.
**Researched:** 2026-12-23, against `main` at `525ea98`, at the owner's request ("research the BMAD-METHOD ... and compare/contrast with our methodology and adopt designs that would help improve our solution").
**Sources:** [`bmad-code-org/BMAD-METHOD`](https://github.com/bmad-code-org/BMAD-METHOD) 7.3.0 at `2047f07`: its docs, `skills/method/bmad-code-review/references/`, `skills/method/bmad-agent-dev/references/`, `docs/reference/ticket-tree.md`, `CHANGELOG.md`, `LICENSE` (MIT) and `TRADEMARK.md`. Neither project was run.
**Confidence:** HIGH that BMAD's files say what is recorded here. LOW as evidence about Warden's models: BMAD publishes no measurement of the points below, apart from release-note figures whose method was not found.

> **Licence.** MIT, so its ideas and text may be used. The names BMad, BMad Method and BMad Core are trademarks. This note takes ideas only and copies no text or code.

## What it does, and what Warden takes

| # | BMAD 7.3 | Warden today | Taken |
|---|---|---|---|
| 1 | A reviewer finishes reading the code before it opens the ticket, plan or rules, and reads the author's claims last, as untrusted testimony (`review-two-pass.md`) | The packet holds the title and the diff; it carries neither the issue nor the PR description (`review/prompt.ts`). PRD §5 plans the opposite order: "Review reads the contract first" | [ADR 0045](../adr/0045-review-reads-code-first-checks-findings-and-shows-coverage.md), as a replay arm |
| 2 | Each finding is checked again against live code and marked confirmed, plausible or refuted. Severity plays no part in that step and is graded afterwards on a written scale (`triage-route.md`) | One session gives the finding and its severity. No scale exists; one case drew `major` once and `blocker` twice ([harness evaluation](AGENT-HARNESS-EVALUATION.md)) | ADR 0045 |
| 3 | Reviewers have a "zero quota". Earlier versions required at least three findings, which users said caused endless rounds ([issue 1332](https://github.com/bmad-code-org/BMAD-METHOD/issues/1332)) | Already the rule: "If you find none, say so. Do not invent problems." | Confirms |
| 4 | Every review ends with what it checked. Missing files are asked for again, and a gap makes the review incomplete | The verdict is "no findings" or "changes needed"; what the session read is not part of the verdict | ADR 0045, from Warden's own tool log |
| 5 | Requirement IDs are carried word for word from plan to result, and `tickets.py trace` reports gaps in both directions | Approved criteria are pinned by digest as one text (`approvals/criteria.ts`); no test or executor result names a criterion | [ADR 0046](../adr/0046-criteria-carry-ids-to-their-proof-and-small-calls-are-recorded.md) |
| 6 | An unattended builder records each small call as the decision, why, and the cost if wrong | One free-text `interpretation` field | ADR 0046 |
| 7 | Rule files changed by the PR are read at the base revision | Already so (`config/trusted.ts`) | Confirms |
| 8 | The builder writes the tests and fills in its own proof table | Separate test session, frozen tests, trusted executor, mutation check (ADRs 0014, 0016) | Not taken; Warden's is stronger |
| 9 | Four parallel reviewers at "high"; default retry and time limits in `bmad-loop` | The panel waits on replay (ADR 0021); limits only when measured or ruled on | Not taken |

## What argues against

- On the [2026-12-12 replay](QWEN4-REVIEW-REPLAY-NITS-APART-2026-12-12.md), the 14 findings on cases labelled clean were checked by hand and 13 were true. A step that removes false findings had little to remove there, so row 2 has to earn its cost on replay.
- The same run missed 5 of 14 known defects. None of the rows above is shown to find them.
- Outside tests of BMAD ran version 6 and mostly judged its planning, not its review. One [50-ticket benchmark](https://uvik.net/blog/spec-driven-development-benchmark/) found that written specs made no difference on one- and two-file changes and helped on changes of six or more files.
