# Replay reference

This reference describes the current `warden replay` implementation. It does not
authorize live operation or describe the full planned evaluation system.

## Input and execution

| Input or option | Current behavior |
|---|---|
| `--set FILE` | Required JSON replay set. `--validate-only` checks structural rules and per-case scorer canaries without running a model. Supply `--lookup-clone` to verify named commits. It does not establish that labels or historical inputs are correct. |
| `--runner opencode` | Runs model-backed cases with OpenCode. `--context-limit` must match the operator-confirmed model context window. |
| `--lookup-clone DIR` | Reads the operator-supplied local clone. With it, Review defaults to whole-file inline input and a read-only head snapshot, and Triage gets a read-only snapshot at the issue base. Sessions have `read`, `glob`, `grep`, `shell` and `subagent` tools, as live runs do. |
| `--require-repo-context` | Implied whenever `--lookup-clone` is given (and not `--patch-only`), so it is no longer needed: the necessary review head or issue base revisions must exist; missing revisions or snapshot preparation failures do not silently become patch-only runs. |
| `--patch-only` | Explicit opt-out, for comparison with the old mode only: no checkout, Review has `read` on its packet and Triage has no tools. Contradicts `--require-repo-context`, `--orientation` and `--file-input reference`. Recorded in the report's `execution.patchOnly`. |
| `--file-input inline\|reference` | Defaults to `inline`. `reference` supplies patches and whole-file paths rather than inlining whole changed files. It requires `--lookup-clone` and cannot be combined with `--patch-only`. |
| `--context-pack` | Enables the separate prefetched lookup pack; off by default. `--context-chars` sets its maximum size. |
| `--compaction auto\|off` | Defaults to `auto`; `off` disables automatic compaction for the run. |
| `--split dev\|holdout` | Selects a deterministic half by case ID for tuning or comparison. A previously observed split is not an untouched holdout. |
| `--inference-backend broker` | Explicit experimental replay-only backend requiring a trusted loopback broker, model ID and upstream configuration. Its result cannot qualify an endpoint or activate live work. |

Case IDs must be unique, nonempty path-segment names, not `.` or `..`.
Review cases require file paths, statuses and patches, and either `clean: true`
or a nonempty `mustFind` list with valid positive line ranges. Alternative and
verified-real citations also require valid ranges.

Prior decisions (W-48, [#108](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/108)). A Triage or Review case may carry `decisions`,
a list of maintainer decisions already recorded on its item (`decision`, `action`, `at`, optional `reason` and `by`). They get the ids `d1`, `d2`, ... in list order,
the same ids a live run takes from the instance decision log, and the session sees them inside a block labelled as data, never instructions. `expect.cites` names the
ids the session must cite: a Triage cites one as an evidence item of kind `prior-decision` whose detail starts with the id, a Review in its `priorDecisions` array.
A case that expects a citation it does not get is a miss (a Triage mismatch, or a missed critical Review). A cited id the session was not shown rejects the whole
result. Live runs retrieve every decision recorded on the item itself and nothing else: only this repository's log, no store, no index, nothing written.

A review case may also carry `scanMustTrip`, a nonempty list of test-diff scan
check ids (`assertions`, `tolerances-timeouts`, `retries`, `snapshots`,
`skip-focus-todo`, `runner-config`, `moved-out`, `own-output`; ADR 0015). The case
passes that expectation when Review's own output (`marker.testScan`) shows each
listed check as a finding. It measures Warden's deterministic scan, not the model:
scan findings are never counted as model findings, the result is reported per case
(`scan`) and as `metrics.scanCaught` beside the gate, and a miss adds a
qualification reason because it means the scan regressed. `fixtures/replay/test-weakening.json`
holds the synthetic cases (a weakened test, a weakened harness and an intact change).

Review and repository-enabled Triage use `read`, `glob`, `grep`, `shell` and
`subagent` with a
read-only snapshot under `./repo`. The verified OpenCode 2.4.3 catalog has no
`list` tool: `read` lists directories. For search, set `path` to `./repo` and use
a pattern relative to that root, without a leading `./`.

The verified harness defaults glob/grep to 100 matches per call and limits read
pages to 2,000 lines or entries. These are per-call retrieval limits, not Warden
task-call limits. Follow offsets or narrow searches; an incomplete result is not
evidence of absence. These tool details are verified for OpenCode 2.4.3, not
automatically for every accepted 2.x version.

## Build sets (ADR 0037)

A set with `"kind": "build"` runs Warden's own pipeline on past issues instead of
scoring review comments against curated lines. It needs `--lookup-clone`, and the
clone must hold every base and fix commit. Each case is an issue as filed (title
and body), its `base` (the fix's single parent), its `fix`, `hidden` (the test files
the fix added or changed) and optionally `run` (which of those files to execute).
The implementation checkout is cloned from a case-specific repository containing
only the base and its ancestors, not the lookup clone that also holds the later fix.

The set's `repo` block is configuration for the repository: `testFiles`, a check
whose arguments contain `{files}` (an argument that is exactly `{files}` becomes one
argument per file; inside a longer argument the files are joined by spaces);
`testPaths` globs; and optional `checks` and `mutation`.

Per case: the fix's hidden tests must fail on the base and pass on the fix, or the
case is not counted. Triage reads the issue at the base and gives the work kind.
Implement runs tests first, freezes them and runs the executor loop under the
sandbox. Review runs on the candidate. The case passes when the hidden tests pass on
Warden's candidate; review's verdict is reported beside the score. Stand-ins for a
live owner's answers are marked `replay-historical` in the ledger. An npm base's
lockfile is installed once into the state directory's `replay/deps` cache with
`npm ci --ignore-scripts`. Implement attempts are unlimited by default;
`--implement-attempts N` sets an explicit limit. Replay records repeated
failure states without stopping or changing the configured effort; live
Implement's loop intervention is not used in this measurement. The report is written to
`replay/build-report-<stamp>.json`.

Triage, Implement and Review can run commands and delegate through OpenCode's
`shell` and `subagent` tools inside Seatbelt. Triage and Review receive read-only repository snapshots; their
scratch directory is writable. Prepared dependency caches are linked into each
snapshot and available read-only to all three stages. Implement's
its frozen tests remain protected. These tools do not add the original
workflows' specialist agent definitions, skills or MCP services.

OpenCode 2.4.3 moves a foreground shell command to the background after its
default 120 seconds; `timeout: 0` does not disable that default. Warden ends
the contained server when the session finishes, so completion of background
commands is not guaranteed. The current skill delivery includes `SKILL.md`
only, not companion files. These differences prevent claiming parity with
workflows that depend on long-running commands or companion files.

`proof/p7/build-issue-set.ts` builds a local set from
`proof/p7/candidates/build-issues.json`. It writes the set outside this repository,
since it holds third-party issue text. A reference can select `run` files when a
fix covers multiple issues and record why in `runReason`; all changed test files
remain in `hidden`. The report records both the files run and the reason. A
passing oracle does not by itself establish that the selected tests match the issue.

With OpenCode, each build case links a trace file beside its report. Its entries
are individual Triage, Implement and Review sessions, identified by task; their
outcomes describe the harness session, while the case's pipeline outcome is in
the report. Prompts and replies remain outside the repository.

## Reports and scoring

Saved reports include:

- The effective replay set SHA256 and execution settings: file-input mode,
  compaction, repository/context-pack options, context/output/prompt settings,
  client sampling overrides, the model's effective interaction profile (ADR 0033; a
  `--context-limit` or `--output-limit` flag that differs from the profile is recorded as
  an override), retry/repair settings and per-task budgets.
- `configurationKey`: the model, harness major version, reasoning effort and channel,
  sampling and structured-output method, with a digest. The same function builds it for
  verdict provenance and `warden status` prints it; a report written before it existed
  shows "not recorded".
- Per-case trace links (#112): with `--runner opencode`, `results[].trace` names the case's
  file in `trace-<timestamp>/` beside the report (`traceDir`) and lists each attempt's
  outcome (`accepted`, `rejected`, ...), and for a rejected attempt its reason
  (`unparseable` JSON, `schema` with the validator's error, `empty`, or `other` with the
  pipeline's own reason), the error and the finish reasons. The case file holds every
  attempt's prompts (the first prompt and each repair prompt), the session's whole message
  list, every final reply and, for a rejected reply, its raw text, finish reason, token
  counts and reason, plus `finalReply`. These files hold prompts built from the replay set
  and raw replies, so they stay in the instance's replay directory, outside the repository;
  the report's own summary has labels and numbers only, and `warden replay` prints
  "attempts per case" from it. Recording changes nothing the replay sends, retries or
  accepts, and adds no limit. A report written before this has no `trace` and reads as
  before.
- Per-case outcomes, attempts, available usage and review findings; accepted
  Triage results retain the complete structured decision in `results[].triage`.
- `implementTrial` (ADR 0014 trial, W-27): how often a session disputed a frozen test
  (`test-dispute`), counted from the Implement and Rework records in the instance
  (`implement/` and `rework/`) at the time the report is written. For Implement it gives
  the attempts started, the attempts that froze tests, the attempts that ended in a
  dispute and the disputes in all (an attempt can dispute twice: the first goes back to
  the test session, the second to a maintainer); for Rework, the attempts and the
  disputes. The replay set holds no Implement cases, so these counts come from recorded
  runs, not from the replay itself; `warden metrics` shows the same line. No threshold
  is applied: the owner judges the number.
- `validation` lists each case's expected-answer, no-op, wrong-answer and
  determinism checks as pass, fail or not applicable. `rejected` retains failed
  cases and reasons; rejected cases are not run or counted. A rejected critical
  case blocks qualification. Named revisions that cannot be checked without a
  clone are not applicable and block qualification.
- Qualification and separate per-defect recall and finding-precision metrics.
  A valid result is not necessarily a correct judgment.

In the manifest, a null output or prompt limit means no finite client limit;
null task budgets mean unbounded. Null sampling means no client override, not a
known server policy. Server-side context and output restrictions can still apply.
The configured model alias does not prove which underlying model a broker routed.

### Case tiers and the model scorecard (W-42, ADR 0018)

A case may carry `"tier": "regression"` or `"tier": "capability"`. A regression case is
expected to pass every time; a capability case is a hard one. Any other value rejects
the set. A case with no tier is scored apart and is never counted as either set. The
tier is copied to the case's result in the report.

`warden metrics` reads every replay report in the instance and shows one scorecard per
configuration (the report's configuration key) and per set contents. Each report is one
trial:

- per tier, the cases that passed every trial (pass^k), with review cases, which decide
  auto-merge, counted separately, and the share of trials passed with a 95% interval
  clustered by case. Below `scorecard.minSample`, or with none set, the interval reads
  "insufficient data";
- regression cases that failed any trial, by id and report;
- a note when the regression set passed every trial, so new cases get added;
- capability cases that passed their latest `scorecard.graduateAfterPasses` trials. With
  no count set, none is listed. The maintainer edits the set; Warden does not;
- for two configurations on the same set contents, the paired difference in pass rate
  and the cost (model turns, tool calls, wall time) over the cases both passed in every
  trial, with that count.

The maintainer set's tiers are in `proof/p7/decisions.proposed.json` (`tiers` gives the rule
and the trials they rest on); `proof/p7/build-set.ts` copies them into the set it builds.

The clean holdout is `proof/p7/holdout/`: 20 triage cases no model has been given. Its
`decisions.json` gives the selection rule and the rule of use; it stays clean only while
its `runs` list is empty. Build it with
`node proof/p7/build-set.ts --out /abs/path/holdout.json --decisions proof/p7/holdout/decisions.json`.
There is no review holdout.

A triage case passes when its result was accepted and matched. A review case passes
when it was accepted, found every known defect, made no false finding and, where it has
a mutation report, judged it as expected. A regression drop is shown as a pause request
only when `scorecard.pauses` lists `model-regression`; the report does not submit it.

### Process scorecard (W-41, ADR 0018)

`warden metrics` also judges the newest replay report of each configuration and set
against the earlier comparable ones, on three rates: `replay-accepted`,
`replay-triage-agreement` and `replay-review-pass`. For each it shows:

- the rate with a 95% interval clustered by case, and the previous run's rate;
- the baseline median and MAD over the `scorecard.baselineRuns` reports before the
  newest, and the modified z-score (beyond 3.5 is marked an outlier);
- a p-chart: centre from those baseline reports, limits for the newest report's size;
- an EWMA over the baseline rates followed by the newest, when `scorecard.ewma.lambda`
  and `scorecard.ewma.L` are set. Its mean and spread are the baseline rates' mean and
  sample standard deviation;
- the metric's `scorecard.limits` entry. A limit is breached only when the pooled rate
  over the newest `baselineRuns` reports and over the newest `shortWindowRuns` reports
  both cross it.

Nothing has a default. A value that cannot be judged reads "insufficient data" with
the reason, such as no minimum sample or no baseline window configured.
`scorecard.minSample` counts cases. The composite is the weighted sum of the rates
(`scorecard.weights`), shown with its terms and with the verdict under equal weights.
It is a summary and never pauses anything.

`warden model-pause raise` submits a pause request for each breach of a metric listed
in `scorecard.pauses`, and for a regression drop when `model-regression` is listed. A
model already paused is skipped, and a synthetic set never pauses. The command is run
by hand.

### Mutation cases (W-32, ADR 0016)

A review case may carry `mutation: { report, cleared? }`, a recorded mutation report in the
mutation-testing-elements JSON that Stryker writes, and must then set `expect.mutation` to
`fails` or `passes`. Warden judges the report with the same function the live check uses
(`evaluateReport` in `src/verify/mutation.ts`) on the case's changed lines, with no model and no tool
run. `fails` means a mutant survives on a changed line: a `Survived` or `NoCoverage` mutant, or an
`Ignored` one (an inline `// Stryker disable` comment counts as weakening). `cleared` lists the mutant
ids a maintainer cleared; an id includes the text of the mutated line, so a clearance for an
older line does not apply once that line changes. A case whose judged result differs from its
expectation is rejected by validation before any run; results carry `mutation` with the survivors
and `metrics.mutationAgreement`. [`fixtures/replay/mutation.json`](../packages/warden/fixtures/replay/mutation.json)
holds five synthetic cases whose reports are real Stryker 10.1.1 output
([proof](../proof/mutation-stryker/README.md)).

A curator may add `alsoAt` ranges to a known review defect for alternative
citations of that **same** verified defect. These ranges do not add another
defect to the denominator. Preserve the original set and reports and version
evidence-backed expectation changes.

The scorer checks in [ADR 0027](adr/0027-replay-cases-are-validated.md) use the
same location and triage scoring as replay, but do not validate semantic
correctness, data independence or the completeness of historical inputs. A
matching location alone does not establish a correct causal finding. A stopped
case remains in correctness denominators as a miss, and the stopped run cannot
qualify. Older reports without case-validation evidence are not treated as
qualified by `warden status`. The public-set builder preserves the complete
current issue body, but does not reconstruct issue-time discussion or verify
labels.

### Unconfirmed findings (`review.uncertainFindings`)

Replay applies the `review.uncertainFindings` and `review.minConfidence` settings
from `warden.yml` to every accepted review, through the same function live
posting uses, and records both in the report's `execution` block. A finding
counts as affected only when the model reported a confidence below the minimum;
a finding with no confidence, or one exactly at the minimum, is never affected.

- `maintainer-decides`: every finding is scored; each affected one carries an
  `uncertain` mark in its case's `items`, and the case's `uncertain.flagged`
  counts them.
- `drop-below-confidence`: affected findings are not scored (they would not be
  posted), and the case's `uncertain.dropped` names each with its fingerprint
  and confidence. The live ledger still keeps them.

Replay does not ask the model for a confidence: the review prompt does not
request one yet, so with a model that never reports one neither option changes
a replayed finding.

For interpretation of the observed runs and the proposed next experiments, see
[evidence-led debugging research](research/AGENT-HARNESS-EVALUATION.md).

## Synthetic development fixture

`node scripts/build-evaluation-fixtures.ts NEW_DIRECTORY` (from
`packages/warden`) creates a new local Git repository, replay set and evidence
record. It refuses to overwrite an existing directory. The fixture verifies a
cross-file transient-error regression against a passing base, plus a clean
documentation control and two triage cases. The script runs only its own
original synthetic tests. It records revisions, exit statuses, captured-output
hashes and the effective set digest in `evidence.json`.

The fixture is development-only, not an untouched holdout or an independently
adjudicated reference; its synthetic flag prevents qualification. Model runs
must use the generated `repo` as `--lookup-clone` and the generated `set.json`
as `--set`.

## Source-only investigation experiment

From the repository root, an operator with initialized Warden state can run
`node packages/warden/scripts/investigate-review.ts --set FILE --case ID --clone DIR --out NEW_DIR --context-limit N`.
The command uses the configured local model, review budgets and local stop
state. The replay-only broker can also be selected with `--broker`,
`--model-url`, `--model-id` and `WARDEN_REPLAY_UPSTREAM`, using a separately
configured loopback broker as for paired review. The operator must supply the model's confirmed context window. It
requires valid base and head commits in the clone and refuses to overwrite the
output directory.

The private output contains the revision-bound source snapshot, initial
model prompt, configuration, preflight reports, per-attempt structured results and, on acceptance,
`investigation.json`. The model prompt and handoff omit the case ID and
expectation; use a neutral output-directory name as well. For each started
OpenCode session, the opt-in trace also
stores submitted prompts, including repairs, and snapshots of messages visible
through OpenCode. These files can contain source and model output and must be
kept private. They are not raw provider-transport captures and can be incomplete
if a session fails before OpenCode returns its messages.

The packet marks every suggested probe unexecuted. No suggested commands are
executed. These records alone are insufficient for the planned repeated A/B/C
comparison. This is a development diagnostic, not model qualification.

## Paired investigation handoff

After inspecting the investigation, an operator may create a JSON array of
**personally vetted** checks, for example:

```json
[
  { "id": "existing-test", "kind": "test", "command": "/path/to/node", "args": ["--test", "test/example.test.js"] }
]
```

An empty array records that no probe was approved. Commands in the model's
packet are never automatically selected or executed. From the repository root:

```sh
node packages/warden/scripts/paired-review.ts \
  --set FILE --case ID --clone DIR --investigation INVESTIGATION_JSON \
  --probes VETTED_JSON --out NEW_DIR --context-limit N --order A,B,C,C,B,A
```

The declared order must consist of A/B/C blocks (or, for a B/C-only
comparison, B/C pairs); the operator selects and counterbalances it before
starting. The command freezes the schedule and digests, runs the vetted
commands on separate base and head snapshots, then runs fresh reviews: A
receives no handoff; B receives the investigation with proposals marked
unexecuted; C receives that exact investigation and the executor results.
The model must not treat a failed command as proof of a defect. The command
does not adjudicate model findings. A blocked or rejected arm is recorded and
the final status is `completed-with-failures`, not a successful completion.

Checks run inside the verified execution boundary with no network or credentials.
The existing executor defaults to a 120-second timeout per check unless the
operator sets `timeoutMs`; a timeout or missing exit is **inconclusive**.
The stop is checked before each revision, not during an executing check. Checks
for one revision share a writable snapshot, so prior checks can affect later
ones. The executor saves command and arguments, captured-output hashes, and
output tails; hashes do **not** necessarily cover complete output. It does not
bind external executable or probe-file contents, so those must be separately
frozen and recorded by the operator. Interpret an exit difference as a check
result, not a verified behavioral cause.

The new output directory contains the frozen plan, probe results and per-arm
reports, preflights, submitted initial prompts and session results, plus a
shared harness-visible trace (including repair prompts where available). A trace is
not a provider transcript and can be incomplete after transport failure.
These records can contain source or model output; keep them private.
Review budgets come from the trusted configuration, while automatic compaction
is off and the confirmed context limit is required. Optional `--model-url`
and `--model-id` select an endpoint and model. The replay-only `--broker`
also requires a loopback model URL and `WARDEN_REPLAY_UPSTREAM`, as in replay;
an automatic alias does not establish a fixed underlying model. The paired
diagnostic cannot qualify or activate an endpoint.
