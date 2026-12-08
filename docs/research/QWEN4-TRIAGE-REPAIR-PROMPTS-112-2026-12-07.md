# Repair prompts that name what was wrong, Qwen4 triage with tools, issue #112

**Domain:** the harness faults measured in [QWEN4-TRIAGE-TOOLS-DEFAULT-112-2026-12-07.md](QWEN4-TRIAGE-TOOLS-DEFAULT-112-2026-12-07.md) (PR 297): rejected replies and whole-attempt rejections with tools on.
**Run:** 2026-12-08 (runs started late 2026-12-07), triage only, the same 30 leak-free cases and set file (SHA256 `d897b47a...5056`), tools on, three runs, `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` (listed `ready`; nothing pulled or swapped). Harness: PR 297's base plus commit e6cee57 of `work/issue-112-repair-prompts`.
**Confidence:** HIGH for the counts. LOW for any cause of an agreement change (section 4).

> **Status: measurement only. Not qualified.** The set is agent-decided (`ownerReviewed: false`). Findings concern the prompt and harness, not the model. No cap, limit or timeout was added. Numbers and ids only: replies and tool output stay in the scratch directories. Part of #112.

## 1. What was read, and what it showed

Rejected replies of PR 297's three tools runs (48) were read in the scratch traces and their cited paths checked against the snapshot at each case's base commit.

- **Citation not in the snapshot: 38 of 48.** For 29 of the 38 the snapshot holds one to five files with that name or path tail (a bare name such as `plan-phase.md`, a tail such as `references/x.md`, one `repo/`-prefixed path). For 9 no file has that name (paths of the reporter's own project, for example under `.planning/`). One of the 38 was a legitimate path with a `repo/` prefix.
- **A legitimate citation rejected as "names no path": 4 of 4, all case 5004.** A cited file with no extension (`gsd-core/bin/gsd_run:2-7`, case 5004) exists at the base; the check needed an extension to see a path. Reproduced against the base commit.
- **Tool-call markup read as `{}`:** in earlier traces (cases 3553, 4869) the first reply was `<tool_call><function=json>...` markup; the extractor read `{}` from it, and the repair prompt said the reply "was JSON but did not conform", or quoted a parser position, never saying it was markup.
- **Truncated JSON:** one missing closing brace was the commonest unparseable fault in earlier arms; the repair prompt quoted the parser but did not say the reply stopped early.
- **Second replies:** 9 of the 48 rejected replies were second replies (after the one repair round), so a reply can still be wrong after one repair.

## 2. Change (harness only)

- Repair prompt wording per fault: tool-call markup (named as markup; no tool runs; write the object as plain text), truncated JSON (the reply stopped early; close every string, brace and bracket), prose (no object in it), and a rejected JSON reply ("was JSON but was rejected: <problem>, change only what the problem names").
- A citation not in the snapshot is told the valid form (a path from the repository root, as glob lists it under `./repo`, optional `:line` or `:from-to`) and every file that has that name or tail (case-insensitive, none left out), or, with none, that a path appearing only in the issue is not in the snapshot and belongs under reporter-claim or observation.
- The citation check now resolves a file with no extension, and a leading `repo/` or `./repo/`.
- Markup before the first brace is never read as the answer; markup inside a JSON string is left alone.
- Repair is no longer limited to one round. It continues while the reply changes; an identical reply ends it (no numeric cap).
- Tests: `packages/warden/test/repair-rounds.test.ts`, `triage-citation-form.test.ts` (fake runner). Suite 850 pass, 0 fail, 1 skipped; `tsc --noEmit` clean.

## 3. Results (30 cases, tools on)

| | Agreement (bar 90%) | Rejected replies | Whole attempts rejected | Sessions |
|---|---|---|---|---|
| PR 297 tools run 1 / 2 / 3 | 20 / 20 / 21 | 19 / 15 / 14 | 4 / 3 / 2 | 34 / 33 / 32 |
| **This change run 1 / 2 / 3** | **23 / 22 / 22** | **9 / 15 / 12** | **0 / 0 / 0** | 30 / 30 / 30 |

- Sum of right case-runs: 67 of 90 against 61. Cases right in all three runs: 21 against 19.
- Rejected replies by reason (runs 1, 2, 3): citation not in snapshot 9, 13, 11; unparseable truncated 0, 1, 1; unparseable other 0, 1, 0. No markup, prose or "names no path" rejection occurred.
- Rejected replies by round: run 1: round 0 only (9); run 2: rounds 0, 1, 2 = 10, 4, 1; run 3: rounds 0, 1 = 11, 1. Highest repair round used: 1, 3, 2. Every attempt ended accepted, so no whole attempt was rejected.
- Cases with a rejected reply in all three runs: 4869, 5061, 5451, 5960, 73, 4027, 47 (7 by this count of rejected replies).
- Flips between runs: 1 against 2: 5321, 4027, 3553, 47; 1 against 3: 5321, 4027; 2 against 3: 3553, 47.
- Median wall per case 475, 574, 717 s, median tool calls 27 to 29. The three runs ran in parallel on one server, so wall times are not comparable.

## 4. Reading (prompt and harness, not the model)

- **Shown:** with the change, no whole attempt was rejected in 90 case-runs (PR 297: 9 rejected attempts across its three runs). Rejected replies: 9, 15, 12 against 19, 15, 14; citations not in the snapshot 9, 13, 11 (PR 297: 15, 11, 12), so run 1 fell and runs 2 and 3 did not. Most citation rejections still occur at the first reply (round 0: 9, 10, 11); the later rounds hold 0, 5, 1 rejected replies, and every attempt ended accepted.
- **Agreement:** 23, 22, 22 against 20, 20, 21: a gain of 2 to 3 cases per run. 6 cases are wrong in all three runs (5061, 5451, 73, 2696, 3340, 4027) and 7 have a rejected reply in all three (section 3); this change does not touch them. 
- **Not shown:** that the repair prompts caused the agreement gain. The earlier note measured spreads of 1 to 2 cases between identical runs and 18 to 21 within the no-tools group; whole-attempt rejections that were retried in PR 297 (new session, new answer) are one route by which the gain could arise, but no case was traced to confirm it. The cause is unknown.
- **Not done:** the citations still rejected at round 0 were not examined again (whether the model now cites the listed file); no snapshot at decision time; review half not run.

## 5. Unverified

- r1's exit status is unknown (its parent script was stopped; its process ended and `r1.json` holds all 30 results). r2 and r3 exited 0.
- Wall times (parallel runs). Another worker's replays on the same server: effect unknown.
- Cause of the agreement change, and whether the model's chosen citations after repair are correct beyond resolving in the snapshot.

## 6. Files

`proof/p7/results/qwen4-triage-repair-2026-12-07.json` (per case: answer, matched, attempts, tool calls, repair rounds per attempt, rejection reasons and rounds).
