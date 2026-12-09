# Qwen4 triage with tools by default versus patch-only, issue #112

**Domain:** the owner's question after PR 295 (triage and review get `read`, `glob` and `grep` by default; `--lookup-clone` implies repository context; `--patch-only` is the opt-out): does giving the model tools change triage on the agent-decided set?
**Run:** 2026-12-07, triage only, the 30 triage cases of `proof/p7/decisions.proposed.json` with the leak-free issue-time packets of [QWEN4-TRIAGE-CONTEXT-112-2026-12-07.md](QWEN4-TRIAGE-CONTEXT-112-2026-12-07.md) section 9. Three runs with the default tools and one run with `--patch-only`, same set, same policy copy, same server, `ddalcu/Qwen4-35B-A3B-MLX-Serve-8bit` (listed `ready`; no model was pulled or swapped). Harness: `main` at f98802c.
**Confidence:** HIGH for the counts (report and trace files). LOW for any reading of why an answer changed: no case has a reading that separates tool use from run-to-run noise (section 4).

> **Status: measurement only. Not qualified.** The set is agent-decided (`ownerReviewed: false`). No prompt, rule, label, setting or workflow was changed, and no limit or timeout was added anywhere. Numbers and ids only: raw issue text, replies and tool output stay in the instance and scratch directories outside the repository. Findings concern the prompt and harness, not the model. Part of #112.

## 1. Setup

- **Packets.** The leak-free set of the context note (issue-time labels, and only the 6 comments that do not state the outcome), plus a `base` per case. Set file SHA256 `d897b47ab784f51afa6f8e128a9208a2bf582b0515b0c314085b3e142e615056`; the 30 base commits are in the results file.
- **Base commit rule (new here, because the earlier sets carry no `base` and tools need a snapshot).** The newest commit on `origin/next` of the lookup clone (`/Users/trekkie/projects/gsd-core-lookup`, 6886 commits) at or before the issue's `created_at` (`git rev-list -1 --before`). 30 of 30 found. The issue creation time, not the decision time, was chosen so the snapshot is what the reporter saw; the comments and labels use the decision time as before. Not tested: a snapshot at decision time.
- **Command.** `warden replay --set SET --runner opencode --context-limit 1048576 --lookup-clone CLONE [--patch-only] --model-url http://127.0.0.1:11234/v1 --repo-dir WORKTREE --trusted-ref scratch/112-triage-tools-policy --home HOME`. The context limit is the server's value for the model (1048576). The policy copy is `main`'s `.github/warden.yml` with the one model line changed to the ready model; the working tree was inert. Recording on (a trace directory per run).
- **Arms.** Tools: `read`, `glob`, `grep` over a read-only snapshot at `./repo`. Patch-only: no checkout, no tools. The tools arm differs from patch-only in the prompt too (median 8315 to 8457 characters against 7003), because the packet names the snapshot and tools.
- **Concurrency.** Tools run 1 overlapped with patch-only and tools runs 2 and 3 for most of its time, and all of them with another worker's two review replays on the same server. Wall times below are therefore not comparable and carry no conclusion.

## 2. Agreement

| Run | Agreement (bar 90%) | Sessions for 30 cases | Rejected whole attempts | Rejected replies |
|---|---|---|---|---|
| Earlier leak-free run 1 / 2 (no tools, no clone) | 18 / 30, 18 / 30 | 30, 30 | 0 | 3 (run 2) |
| Context-free 12-07 / earlier baselines (no tools) | 19, 18, 18, 18 / 30 | | | |
| **Patch-only today** | **21 / 30** | 30 | 0 | 2 |
| **Tools run 1** | **20 / 30** | 34 | 4 | 19 |
| **Tools run 2** | **20 / 30** | 33 | 3 | 15 |
| **Tools run 3** | **21 / 30** | 32 | 2 | 14 |

- Tools: 20, 20, 21 (sum 61 of 90 case-runs). No tools on this set (earlier leak-free 18 and 18, patch-only today 21): 57 of 90. The spread inside the no-tools group (18 to 21) is larger than the gap between the two groups.
- Same-day comparison: patch-only 21, tools 20, 20, 21. **No agreement difference is measurable at this number of runs.**

## 3. Flips

Answer (outcome label) differs between runs of identical configuration: tools 1 against 2: 3 cases (5321, 5726, 4027); 1 against 3: 3 (5726, 5494, 47); 2 against 3: 5 (5321, 5726, 4027, 5494, 47). Earlier no-tools pair: 4. Across the three tools runs 25 cases give one answer, 4 give two, 1 gives three (5726). Across the three no-tools runs (earlier two plus patch-only): 24 one answer, 6 two.

Right counts per case (of 3 runs): tools 3 of 3 right: 19 cases; 0 of 3: 8 (5061, 5451, 73, 2696, 3340, 4027, 3553, 47); one or two of 3: 3 (5321, 5726, 5494). No tools: 3 of 3: 16; 0 of 3: 9; one or two: 5.

| Direction | Cases |
|---|---|
| Right in 3 of 3 tools runs, fewer without tools | 3534, 4521, 4884, 2167, 3580 |
| Right in 3 of 3 without tools, fewer with tools | 5321, 5726 |
| Right with tools, never without | 5494 (1 of 3) |
| Wrong in all 3 tools runs and in some no-tools run that was right | none |

The five in the first row are all cases that flip between runs of the no-tools configuration itself (the earlier leak-free note lists 3534, 2167, 4521, 3580 as flipping), so their rise is inside known noise. 4884 was wrong in two of three no-tools runs and right in all three tools runs; with one case it is not separable from noise.

Cases whose **answer** moved: 3340 is likely-bug in all three no-tools runs and needs-info in all three tools runs (still wrong; expected not-actionable). 2696 is likely-bug or feature-proposal without tools and likely-bug in all three tools runs (still wrong). 5494 (expected not-actionable) is likely-bug without tools and needs-info, needs-info, not-actionable with tools.

## 4. Did the model use the tools, and did the answer depend on it

- **Use.** 30 of 30 cases made tool calls in every tools run (cases with zero calls: 0). Calls per case across all attempts of the case: run 1 median 29, min 7, max 64 (941 calls); run 2 median 29, min 13, max 122 (949); run 3 median 27, min 8, max 90 (901). By tool: run 1 `grep` 444, `read` 385, `glob` 111; run 2 443, 399, 107; run 3 401, 390, 110. Model turns per session median 16 to 17 (patch-only 1).
- **Failed calls.** 8, 7 and 2 per run of 941, 949 and 901: path or file not found (5, 7, 2), one binary file, one invalid regex and one call to a tool name the harness does not have (all run 1). The rest completed.
- **Answer changed because of tool use?** Not determinable from this data. Every case that has a tools answer different from some no-tools answer also had a call count above 0, because every case made calls, so "no calls, no change" cannot be tested. The reference group (three no-tools runs) is unanimous in 24 of 30 cases and the tools group in 25 of 30. In only one case are both groups unanimous with different answers (3340, needs-info against likely-bug, wrong either way); in two cases (3340, 5494) none of the tools answers appears among the no-tools answers. **The measurement supports "tool use changed the label of 3340 in the same wrong direction in 3 of 3 runs" and nothing more.** Whether that follows from something the model found in the snapshot is **unknown** (tool output and reasoning were not read for this note).
- **Right answers that tools did not reach.** The eight cases wrong in all three tools runs are 2696, 3340, 4027 (expected not-actionable), 73, 3553, 5061, 5451 and 47. Of the five not-actionable cases (2696, 3340, 4027, 4884, 5494) the tools runs are right in 4 of 15 case-runs (4884 three times, 5494 once) and the no-tools runs in 1 of 15 (4884 once); 4884 is a case that already flips without tools, so the 4 against 1 is inside the noise seen elsewhere. The hypothesis that repository content would settle the not-actionable cases is not supported by 3 of those 5 staying wrong in every run.

## 5. Rejected attempts and reasons (traces)

- **Patch-only:** 2 rejected replies (4869: schema other; 2696: unparseable); 0 rejected whole attempts; 30 sessions.
- **Tools:** rejected replies 19, 15, 14 and rejected whole attempts 4, 3, 2 (sessions 34, 33, 32 for 30 cases; `SESSION_ATTEMPTS` is unbounded).
  - **Citation not in the snapshot (schema):** 15, 11, 12 replies. The validator rejects a cited path that is not in the repository snapshot (`triage` citation check); the model named a path not present at the base. Which kind of path (for example a name without its directory, or a file from a different commit) was not examined. This is the rejection type the tools arm adds: 38 of 48 rejected replies.
  - **Citation names no path (schema):** 0, 4, 0.
  - **Unparseable JSON:** 3, 0, 1 (the known unclosed-brace and content-after-object faults; patch-only had 1).
  - **Schema other:** 1, 0, 1.
- Cases with a rejected reply or attempt: run 1: 12 cases; run 2: 10; run 3: 11; patch-only: 2. With a rejection in all three tools runs: 4869, 5451, 5960, 73.
- 0 rejections for prior-decision, escalation, proposal, severity, risk or quickWin, as before. 0 sessions hit a budget (none set).

## 6. Reading (prompt and harness, not the model)

- **Shown:** with the default tools (read, glob, grep) the 30-case triage agreement is 20, 20, 21 of 30 against patch-only 21 today and 18, 18 earlier; the difference is inside the run-to-run spread of identical configurations. The model calls the tools in every case, about 28 times per case, so the tools are used and are not what moves the labels measurably.
- **Cost:** tools sessions take 16 to 17 model turns against 1, about 7 times the median wall (720, 683 and 687 s against 102 s; confounded by concurrency, so the ratio is not a measurement), and add a rejection class (cited path absent from the snapshot, 38 of 48 rejected replies) that is part of why 10 to 12 cases per run carry a rejected reply or attempt (patch-only: 2).
- **Not shown:** that tools do not help triage in principle. The cases where repository content could settle the answer (reproducibility, already implemented) were not separated from those that rest on a maintainer's policy choice, and whether any snapshot content bears on the `wontfix` cases was not examined.

## 7. Unverified

- Why any answer moved (3340, 5494, 2696): tool output and reasoning were not read; all statements about cause are open.
- Whether the base at issue creation time versus decision time changes the answers.
- Whether the citation rejections come from the model citing a path from memory, from a path relative to a different root, or from an issue-time snapshot that lacks a file the model was told about; the rejection text names the path but the cause was not traced case by case.
- Wall-time comparison (overlapped runs).
- Review half: not run here. A different worker ran two review replays on the same server concurrently; their dirs and processes were not touched, and any effect of their load on these answers is unknown.
- Three tools runs and one patch-only run, 30 cases: agreement differences of one or two cases are not measurable.

## 8. Next changes, by evidence (none applied)

1. **Citation rejections (the only tools-specific cost).** Show the model the valid citation form (a path relative to `./repo` that exists), or accept a citation whose file exists under a different root; unmeasured. The repair prompt already names the schema error; whether it also names the correct form was not read here.
2. **More runs per arm** before any claim about agreement; the three-run groups differ by 1 to 2 cases.
3. **Separate cases by whether the repository can settle the label** (reproducibility, already implemented) from cases that are maintainer policy (`wontfix`); only the first group can respond to tools.
4. **Tool-name malformed markup (run 1, one call):** harness answered "no tool named"; the model recovered. No change proposed.

No numeric caps are proposed.

## 9. Files

- Per-case numbers: `proof/p7/results/qwen4-triage-tools-2026-12-07.json` (answers, matched, attempts, tool calls by name and status, rejection categories, base commit per case, attribution fields).
