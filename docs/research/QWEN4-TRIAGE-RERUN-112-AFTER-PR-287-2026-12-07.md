# Qwen4 triage replay after PR 287 (evidence offer, repair reason, null fields), issue #112

**Domain:** One recorded replay of the 30 curated triage issues for `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` on `main` at `b36193d` (PRs 284 to 287 in), compared with the 2026-12-06 baseline and the 2026-12-07 A/B arms, and the traces read for what is still rejected or still wrong.
**Run:** 2026-12-07, triage only, 30 sessions, 886 s of case wall time (median 29 s per case).
**Confidence:** HIGH for the counts (replay report and trace files). LOW for causes of single-case outcomes: one run, and the A/B note already showed that identical configurations flip cases.

> **Status: measurement only. Not qualified, and nothing here claims qualification.** The set is agent-decided (`ownerReviewed: false`). No prompt, rule, label, setting or code was changed. Numbers and ids only: prompts, raw replies and issue text stay in the instance's replay directory outside the repository. Part of #112.

## 1. Setup

- Harness: `main` at `b36193d`. Set: the same set file as the baseline and the A/B arms (SHA256 `5ee6e613ad16115cc4cf51e17a5d4381657442c35befe9f803f402d660e49e41`, rebuilt with `proof/p7/build-set.ts` and `proof/p7/decisions.proposed.json`). The replay was run on its 30 triage cases written to a triage-only set, so the replay's own `execution.setSha256` differs from the full set's. The replay requires no review half to run (`0 PR / 30 issue`; it reports "qualified: false" because of the missing PR cases, as expected); no review case was run.
- Model: the one the server listed `ready` at `http://127.0.0.1:11234/v1`, `--context-limit 1048576`. Configuration key identical to the earlier runs (digest `240517d5...bc29` in the A/B file). No attempt cap, no budgets (`maxAttempts: null`, `schemaRepairRounds: 1`).
- Model selection as before: `warden replay` has no `--model` flag; the policy was read from the local scratch ref `scratch/112-ab-policy` (its `.github/warden.yml` differs from `main`'s in the one model line; verified by diff). `.github/warden.yml` in this change is untouched. Scratch warden home initialised with `warden setup`; recording on by default.
- Triage has no tools and no checkout in any run, so this run is the same configuration as the earlier triage runs apart from PR 287 and the code since 12-07 morning.
- Per-case numbers: `proof/p7/results/qwen4-triage-rerun-2026-12-07.json`.

## 2. Result against the baseline and the arms

| Measure | 2026-12-06 | Arm A | Arm B | This run |
|---|---|---|---|---|
| Triage agreement | 18 of 30 | 18 of 30 | 18 of 30 | **19 of 30 (63%)**, bar 90% |
| Triage sessions for 30 cases | 75 | 108 | 167 | **30** |
| Whole attempts rejected | not recorded | 78 | 137 | **0** |
| ... for citing a prior decision no one was shown | not recorded | 73 | 126 | **0** |
| Cases with more than one attempt | 6 | see the A/B note | see the A/B note | **0** |
| First replies rejected, repaired in the same attempt | not recorded | 58 of 108 | 104 of 167 | **3 of 30** |
| Session wall s, median / p95 / max | 38 / 61 / 91 | not comparable (concurrent) | not comparable | 26 / 42 / 48 |

- The word "prior-decision" does not occur in any of the 30 first prompts (checked in the traces), so the evidence offer no longer invites the kind. Evidence kinds in the 29 plain-JSON final replies (the 30th is code-fenced): reporter-claim 95, observation 31, citation 25, prior-decision 0.
- The six cases that retried on 12-06 (issue-5560 at 21, 3534 at 18, 5857 at 4, 3241 and 5494 at 3, 73 at 2) and the A/B-only retried cases (5004, 5061, 4039, 4521, 5189, 5451, 4884, 5960) took one attempt each.
- Optional fields in the 29 plain-JSON final replies: `escalation` null in 29 of 29, `proposal` null in 19 of 29, and neither caused a rejection. 0 of 30 first replies were rejected for `escalation` or `proposal`, against 21 and 8 error mentions in arm A.

## 3. Per-case outcome changes and noise

"Right" is the label match. Same function as the A/B note.

| Case | 12-06 | Arm A | Arm B | This run | Expected |
|---|---|---|---|---|---|
| issue-4521 | right (feature-proposal) | wrong (not-actionable) | wrong (not-actionable, after 2 rejected feature-proposals) | wrong (not-actionable) | feature-proposal |
| issue-5560 | wrong (not-actionable, 21 attempts) | right (feature-proposal, 53 attempts) | right (45 attempts) | right (feature-proposal, 1 attempt) | feature-proposal |
| issue-1650 | wrong (likely-bug) | right (needs-info) | right | right (needs-info; the first reply had no JSON, repaired) | needs-info |
| issue-3580 | right (needs-info) | wrong (likely-bug) | wrong | right (needs-info) | needs-info |

- **Flips between this run and arm A: 1 of 30 (issue-3580).** Against arm B: the same 1 (arms A and B agree on all 30). Against 2026-12-06: 3 (4521, 5560, 1650). Outcome labels (not only right/wrong) differ from arm A on 2 cases: issue-3580 and issue-2696 (needs-info then, likely-bug now, wrong both times).
- Reading: the 19 versus 18 is one case, and it is a case (3580) that moved between two runs of the same configuration before. With one run, the +1 is **within the noise already shown** (arms A and B versus 2026-12-06 differ on 4 cases with no change at all). The change in attempts (275 of the A and B attempts rejected, 199 for the prior-decision kind, versus 0 here) is not noise: the mechanism is removed from the prompt (section 4).
- The effect of PR 287 on labels: not shown. Where PR 287 removed retries, the labels that had been rejected were mostly already accepted labels (the A/B note: 71 of 73 and 124 of 126), so agreement was never expected to move much. Issue-5560 now gets its accepted label on the first attempt.
- issue-5560 on 12-06 ended on not-actionable; neither arm nor this run reproduces it. How that draw came out is still unknown.

## 4. What is still rejected (traces)

3 of 30 first replies were rejected, all repaired by the one repair round in the same attempt; no whole attempt was rejected.

| Case | First-reply rejection | Prompt or schema source |
|---|---|---|
| issue-4039 | unparseable: mismatched `]` where `}` was expected, at the end of a questions array (reply 7675 chars, finish reason `stop`) | output contract `runner/agent-runner.ts:57-62`, repair `runner/agent-runner.ts:81-82` (`repairPrompt`), sent from `runner/opencode.ts:353` |
| issue-1650 | unparseable: "no JSON object in the reply (2418 chars)": the reply is prose with markdown (finish reason `stop`) | same contract; the prompt says "a single JSON object and nothing else (no prose, no code fences)" |
| issue-4027 | schema: `/severity must be equal to one of the allowed values`; the reply has `"severity":null` (with `risk` "low", `quickWin` false) | `triage/schema.ts:20` (`severity` enum, no null; PR 287 relaxed only `proposal` at `:23` and `escalation` at `:25`) |

- The repair prompt sent back the exact error text in each case ("did not conform to the schema: /severity must be equal to one of the allowed values", "the parser said ..."); all three repaired.
- The missing-brace failure of the earlier arms (24 of 25 unparseable first replies in arm A) happened 0 times here; the 2 unparseable replies are a mismatched bracket and a prose reply. Whether this is PR 287, the seed or the load on the server (the arms ran two at a time) is **unknown**.
- Rejection reasons of the earlier schema-misfit kind (escalation as an empty string, proposal as null): 0.

## 5. Still-wrong cases (11 of 30): reply and what the prompt showed

What the model saw in all 11: the fixed method and five outcome rules (`triage/slice.ts:44-55`, rules text at `triage/rules.ts:20-34`), then `ISSUE #1: <title>`, `author: reporter`, `labels: (none)`, the body, and `CONVERSATION: (none)` (`triage/slice.ts:53`); the output contract with the JSON Schema; no tools, no repository, no recorded decisions. The replay never supplies labels, state or comments (the set holds title and body only), so the prompt cannot show a duplicate, a fix, a maintainer reply or a closure. Prompt sizes 5378 to 8832 chars. Replies below are described, not quoted.

| Case | Expected | Got | What the reply says about its choice (read from the trace) |
|---|---|---|---|
| issue-5061 | likely-bug | feature-proposal / enhancement | Treats the reported behaviour as the exemption list working as designed and the ask as widening it. Applies rule 3 ("concrete defect") as not met. |
| issue-5451 | likely-bug | feature-proposal / enhancement | States the reported incident is not a product defect, the reporter calls the suggestions "not demonstrated defects"; lists three enhancement items. |
| issue-4521 | feature-proposal | not-actionable / other | A test-maintenance batch task. Says rule 3 fails (no symptom), rule 2 fails (nothing missing), and it proposes no new product behaviour, so rule 4 does not fit; falls through to rule 1. |
| issue-73 | feature-proposal | not-actionable / feature | A phase tracking issue whose body says the work is implemented and criteria ticked. Reads rule 1 "already implemented" off the issue's own text. |
| issue-3553 | needs-info | feature-proposal / enhancement | Calls it an actionable enhancement with a supplied candidate; notes in the summary that no logs or measurements were supplied. |
| issue-47 | needs-info | likely-bug / bug | Calls it a concrete defect with steps, output and diagnosis; notes the reporter's own uncertainty about one scan and judges the other sufficient. |
| issue-2696 | not-actionable | likely-bug / bug | A functional gap with reproduction and three suggested remedies; every evidence item is a reporter claim. |
| issue-3340 | not-actionable | likely-bug / bug | Concrete validator defect with a repeating reproduction; says the source was not inspected. |
| issue-4884 | not-actionable | likely-bug / bug | Well-specified defect in phase progression with an observed wrong state. |
| issue-5494 | not-actionable | likely-bug / bug | Concrete defect: a declared query fails to resolve while a sibling command works. |
| issue-4027 | not-actionable | feature-proposal / feature | Feature request with scope, non-goals and approach supplied; says no defect applies. |

What the evidence shows, and does not:

- **Shown:** for the five expected-`not-actionable` cases (2696, 3340, 4884, 5494, 4027), the prompt contains the issue text alone. Rule 1 names duplicate, already fixed, intended behaviour or out of scope (`triage/rules.ts:21`); none of these is observable from title and body when the replay supplies no labels, conversation or repository. In each reply the model's reasoning is consistent with the supplied text (a concrete symptom, or a concrete request). Whether the expected label is derivable by any reader from this packet is **unknown**: the set records the label, not the reason (the set is agent-decided and not owner-reviewed).
- **Shown:** 10 of the 11 (5061, 5451, 73, 3553, 47, 2696, 3340, 4884, 5494, 4027) are wrong in all four runs (12-06, arm A, arm B, this run); issue-4521 is wrong in three of four. These are stable wrong answers, not noise.
- **Shown for 4521 and 73:** each reply names the rule it relied on (rule 4 not fitting a test-maintenance task; rule 1 "already implemented" matched by the issue's own statement). Rule 4 defines a feature or enhancement request; rule 1 does not distinguish "implemented per the reporter" from "verified implemented". Whether rewording either rule would move these cases is **unmeasured**.
- **Unknown:** for 5061, 5451, 47 and 3553 the set's label is a judgement (bug, bug, needs-info, needs-info) the reply disagrees with in a stated, readable way; whether the label or the reply is right is for the owner's review, not this measurement.
- Several summaries state that the repository was not inspected (read-only session, no tools); the output contract tells the session so (`runner/agent-runner.ts:57`).

## 6. Next prompt and harness changes the evidence supports (none applied)

By cases touched and confidence of the mechanism:

1. **Replay input fidelity for triage** (touches up to 5 cases: 2696, 3340, 4884, 5494, 4027). The packet carries no labels, conversation or state, so rule 1 cannot fire except on the issue's own words. Options for an experiment: record in the set why each `not-actionable` label was given and whether that information is visible at triage time; if it is, add it to the packet the way a live run has it (live triage reads comments and labels, `triage/slice.ts:45,53`); if it is not, the cases measure something other than the live task. Needs the owner's review of the labels first (agent-decided set).
2. **Rule 1 and rule 4 wording, tested one at a time** (issue-73 and issue-4521): whether "already implemented" means stated by the reporter or verified; whether a test-maintenance task is a `feature-proposal`, `not-actionable` or needs a sixth path. Measure by repeating the 30 cases at least twice before and after; this run's noise (1 flip against arm A) is the floor.
3. **Treat null as absent for `severity`, `risk` and `quickWin`** as PR 287 did for `proposal` and `escalation` (`triage/schema.ts:20-22` versus `:23,25`): one first reply (issue-4027) was rejected for `"severity":null`, repaired in one turn. Cost: one model turn. Low priority.
4. **Missing brace and prose first replies** (2 of 30 here, 25 of 108 and 49 of 167 in the arms): repaired every time. Whether `json_schema` structured-output mode removes them is unmeasured (`structured-output prompt-only` in the configuration key).
5. **Repeat before attributing**: three runs of triage (12-06, arm A and B as one, this run) show 18, 18 and 19 of 30 with 3 to 4 cases moving; a repeat of this run would put a number on the noise (the A/B arms ran concurrently, this one did not).
6. Labels of the other four disputed cases (5061, 5451, 47, 3553): owner review of the labels, not a prompt change.

No numeric caps are proposed.

## 7. Not verified

- Run-to-run variance of this configuration (one run).
- Whether the 3 first-reply rejections (versus 58 of 108 in arm A) came from PR 287, the server's load (two clients at once in the arms) or chance; PR 287 does not touch the brace failure.
- Why issue-5560 ended on not-actionable on 12-06.
- Whether the expected labels of the 11 wrong cases are right (agent-decided set).
- Review half: not run; nothing here says anything about review.
- issue-2856's accepted final reply is wrapped in a markdown code fence although the contract says no code fences; the replay's parser accepted it. Not counted as a rejection; whether other harness parsers would is not checked.
