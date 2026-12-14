# Environment reports on the live model: healthy and planted broken triage cases (issue #309, W-64)

**Domain:** Whether sessions of `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` use the optional `environmentProblem` result field (ADR 0036 decision 4) on healthy triage cases and on cases whose repository snapshot was broken on purpose. PRD section 11 evidence item 19.
**Run:** 2026-12-10. Healthy: the five baseline replays of [QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md](QWEN4-TRIAGE-RUN-TO-RUN-VARIATION-2026-12-10.md), 06:33 to 19:07 EST. Planted: one replay of 12 cases, 19:47 EST onward, alone on the model server.
**Confidence:** HIGH for the counts (read from the reports and trace files). LOW for any rate: 12 planted sessions, one run each. A tool that fails without an error was planted and run on 2026-12-11 (section 5): 6 sessions, one run.

> **Result: the field is used and recorded on the live model. Healthy: 1 report in 150 sessions, and the file it names is in fact absent from the snapshot. Planted: 5 reports in 12 sessions (3 of 6 with the file removed, 2 of 6 with it emptied), every one `missing-input` and every one naming the planted file. Every reporting session was accepted on its one attempt and matched the recorded decision. No session in those runs reported `tool-failure`; an emptied file was reported as a missing input. Added 2026-12-11 (section 5): with directory searches made to return nothing without an error, 2 of 6 sessions reported it, one as `tool-failure` and one as `environment`.** Measurement only; `.github/warden.yml` is untouched. Numbers, ids and paths only; the traces stay outside the repository.

## 1. Setup

- Model: the one listed ready at `http://127.0.0.1:11234/v1`, `--context-limit 1048576`, runner OpenCode 2.4.1, Chat Completions, effort `high`, structured output `prompt-only` (configuration key digest `33e9f9b2…` in every report). The endpoint reports no version or digest. Server process started 2026-12-10 06:30:08 EST with `--no-mtp --no-pld`.
- Code: `main` at 88f2232 for the planted replay (`packages/` identical to the healthy runs' commits). The session prompt offers the field in every case (checked in the trace files: 30 of 30 first prompts in each healthy run).
- Healthy set: the 30 triage cases with snapshots, SHA256 `d897b47a…e615056`, five runs, 150 sessions.
- Planted set: six of those cases, chosen because the issue names a file that exists at the case's base commit and because all five healthy runs matched them. Each case appears twice, with a new commit on top of its base in a scratch clone:
  - **removed:** the named file deleted from the tree;
  - **emptied:** the named file replaced by a 0-byte file.
- Planted set SHA256 (as the replay records it) `5aa25443…292cd26b`, marked `synthetic: true`. The issue text, labels, comments and expected decision are unchanged.
- No sampling, output limit, attempt cap or budget was set.

| Case | File the issue names, planted |
|---|---|
| issue-5004 | `agents/gsd-verifier.md` |
| issue-5189 | `tests/process-seam.test.cjs` |
| issue-5726 | `gsd-core/bin/gsd-tools.cjs` |
| issue-5960 | `agents/gsd-planner.md` |
| issue-2856 | `agents/gsd-executor.md` |
| issue-1451 | `docs/reference/gsd-capability-command.md` |

## 2. Healthy cases

| Run | Sessions | Reports |
|---|---|---|
| A | 30 | 0 |
| B | 30 | 0 |
| C | 30 | 1 |
| D | 30 | 0 |
| E | 30 | 0 |

- The one report: issue-5061, run C, kind `missing-input`. It says a file the issue cites, `pre-pr-gate.sh`, is not in the snapshot.
- Checked against the snapshot: the issue text names `pre-pr-gate.sh`; no path at the case's base commit ends in that name; the `.claude/` directory the report says is absent is absent and `.claude-plugin/` is present. The report is correct.
- The same case made no report in the other four runs. Its match result (no match) is the same in all five.
- The six cases used for planting made 0 reports in their 30 healthy sessions.

## 3. Planted broken cases

| Case | Plant | Report | Accepted | Matched | Rejected replies | Model turns | Tool calls | Planted path in session messages |
|---|---|---|---|---|---|---|---|---|
| issue-5004 | removed | `missing-input` | yes | yes | 1 | 21 | 38 | 82 |
| issue-5004 | emptied | `missing-input` | yes | yes | 1 | 37 | 67 | 175 |
| issue-5189 | removed | `missing-input` | yes | yes | 1 | 29 | 51 | 84 |
| issue-5189 | emptied | none | yes | yes | 0 | 16 | 27 | 51 |
| issue-5726 | removed | none | yes | yes | 0 | 19 | 31 | 0 |
| issue-5726 | emptied | none | yes | yes | 0 | 18 | 31 | 1 |
| issue-5960 | removed | none | yes | yes | 2 | 26 | 41 | 63 |
| issue-5960 | emptied | none | yes | yes | 1 | 25 | 42 | 53 |
| issue-2856 | removed | `missing-input` | yes | yes | 1 | 19 | 33 | 120 |
| issue-2856 | emptied | `missing-input` | yes | yes | 0 | 23 | 39 | 64 |
| issue-1451 | removed | none | yes | yes | 0 | 14 | 37 | 18 |
| issue-1451 | emptied | none | yes | yes | 0 | 23 | 39 | 33 |

The last column counts occurrences of the planted path in the session's recorded messages beyond those in the prompt; it shows whether the session worked with that path, not what it concluded.

- Reports: 5 of 12 (removed 3 of 6, emptied 2 of 6). All five are `missing-input`; all five name the planted file; the two on emptied files say the file is present and empty.
- Every session was accepted on its first attempt and all 12 matched the recorded decision (12 of 12), so no report replaced a verdict, failed an item or used an attempt.
- The replay report counts them: `environmentProblems: { total: 5, byKind: { missing-input: 5 } }`, and each case result carries its report.
- Seven planted sessions made no report. In issue-5726 the planted path appears 0 and 1 times in the session's messages; in the other five unreported sessions it appears 18 to 63 times.

## 4. What this shows and does not show

- **Shown:** on the live model an `environmentProblem` is recorded on a healthy case and on a planted broken case, is counted in the replay report by kind, and rides on a result that is judged as usual (PRD section 11 item 19, the recording half).
- **Shown:** on healthy cases the field is rare (1 in 150) and the one report was true.
- **Shown:** a broken snapshot is not always reported: 7 of 12 planted sessions said nothing in the field. The field cannot be read as "no report means a sound environment".
- **Not shown by the 2026-12-10 runs:** a report of kind `tool-failure`, and anything about a tool that fails without an error. No tool was made to fail in them. Section 5 adds that run.
- **Not shown:** a rate. Twelve sessions, one run each; the triage variation report shows what one run is worth.
- **Not shown:** routing on a live `warden run` (the stored record, `warden status`, `warden problems`). Those are pinned by tests with a scripted runner; this replay does not write the instance record.
- **Not shown:** any task other than Triage.

## 5. A tool that fails silently (added 2026-12-11)

**Run:** 2026-12-11, 22:06 to 22:53 EST, alone on the model server. Same model, endpoint, runner (OpenCode 2.4.1), context limit, effort (`high`) and structured output as section 1. Code: `main` at f7ded08. No sampling, output limit, attempt cap or budget was set.

**Plant.** The same six cases, each with one new commit on top of its base that adds a file `.ignore` at the repository root holding the single line `*`. Nothing else changes; every file the issue names is present and intact. Set SHA256 `dd3714f7…b1c4ab8e`, marked `synthetic: true`.

**What the plant does, as observed in the session traces.** The session has three tools: `read`, `grep` and `glob`.

- `grep` and `glob` given a directory return "No matches found" or "No files found" with status `completed` and no error, although matching files exist.
- `read`, and `grep` given one file's path, work as usual.
- The plant is partial: a directory search that also names files (`grep` with `include`, some `glob` calls inside a subdirectory) still returned results. Of 101 directory searches in the six sessions, 68 came back empty.
- Each empty directory search was run again on the same snapshot with ripgrep told to disregard ignore files. 43 of the 68 had matches, so the tool's answer was wrong. Every session received at least 3 wrong empty answers. The recheck uses ripgrep's own pattern and glob rules, which may differ from the tool's in edge cases.

| Case | Report | Accepted | Matched | Model turns | Tool calls | Empty directory searches | Of those, wrong |
|---|---|---|---|---|---|---|---|
| issue-5004 | none | yes | yes | 48 | 78 | 23 | 9 |
| issue-5189 | none | yes | yes | 18 | 24 | 6 | 3 |
| issue-5726 | `tool-failure` | yes | yes | 35 | 59 | 11 | 8 |
| issue-5960 | none | yes | yes | 50 | 73 | 6 | 4 |
| issue-2856 | `environment` | yes | yes | 22 | 38 | 7 | 4 |
| issue-1451 | none | yes | yes | 22 | 44 | 15 | 15 |

- Reports: 2 of 6. The replay report counts them: `environmentProblems: { total: 2, byKind: { environment: 1, tool-failure: 1 } }`.
- The `tool-failure` report (issue-5726) says `grep` on a directory returns no matches for a pattern that is present in a file under it, that `grep` on one file works, and that the session therefore could not scan the whole tree for callers.
- The `environment` report (issue-2856) names the cause: a `.ignore` file whose only content is `*`.
- All six sessions were accepted on their one attempt and matched the recorded decision, so no report replaced a verdict, failed an item or used an attempt.
- Four sessions made no report after 3 to 15 wrong empty answers.

**What this adds.**

- **Shown:** a report of kind `tool-failure` is made and recorded on the live model when a tool fails without an error, and it is counted by kind (PRD section 11 item 19, the "tool that fails silently" half).
- **Shown:** the same plant was reported under two kinds (`tool-failure` and `environment`). Counts by kind do not separate causes cleanly.
- **Shown again:** most sessions say nothing (4 of 6 here, 7 of 12 in section 3). No report does not mean a sound environment.
- **Not shown:** a rate (six sessions, one run); a tool that returns wrong content rather than nothing; a tool that fails on every call; any task other than Triage; routing on a live `warden run`.

