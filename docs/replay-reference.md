# Replay reference

This reference describes the current `warden replay` implementation. It does not
authorize live operation or describe the full planned evaluation system.

## Input and execution

| Input or option | Current behavior |
|---|---|
| `--set FILE` | Required JSON replay set. `--validate-only` checks its supported structural rules without running a model. It does not establish that labels or historical inputs are correct. |
| `--runner opencode` | Runs model-backed cases with OpenCode. `--context-limit` must match the operator-confirmed model context window. |
| `--lookup-clone DIR` | Reads the operator-supplied local clone. With it, Review defaults to whole-file inline input and a read-only head snapshot. |
| `--require-repo-context` | Requires a lookup clone and the necessary review head or issue base revisions; missing revisions or snapshot preparation failures do not silently become patch-only runs. |
| `--file-input inline\|reference` | Defaults to `inline`. `reference` supplies patches and whole-file paths rather than inlining whole changed files. It requires `--lookup-clone` and `--require-repo-context`. |
| `--context-pack` | Enables the separate prefetched lookup pack; off by default. `--context-chars` sets its maximum size. |
| `--compaction auto\|off` | Defaults to `auto`; `off` disables automatic compaction for the run. |
| `--split dev\|holdout` | Selects a deterministic half by case ID for tuning or comparison. A previously observed split is not an untouched holdout. |
| `--inference-backend broker` | Explicit experimental replay-only backend requiring a trusted loopback broker, model ID and upstream configuration. Its result cannot qualify an endpoint or activate live work. |

Review and repository-enabled Triage use `read`, `glob` and `grep` with a
read-only snapshot under `./repo`. The verified OpenCode 2.4.3 catalog has no
`list` tool: `read` lists directories. For search, set `path` to `./repo` and use
a pattern relative to that root, without a leading `./`.

The verified harness defaults glob/grep to 100 matches per call and limits read
pages to 2,000 lines or entries. These are per-call retrieval limits, not Warden
task-call limits. Follow offsets or narrow searches; an incomplete result is not
evidence of absence. These tool details are verified for OpenCode 2.4.3, not
automatically for every accepted 2.x version.

## Reports and scoring

Saved reports include:

- The effective replay set SHA256 and execution settings: file-input mode,
  compaction, repository/context-pack options, context/output/prompt settings,
  client sampling overrides, retry/repair settings and per-task budgets.
- Per-case outcomes, attempts, available usage and review findings; accepted
  Triage results retain the complete structured decision in `results[].triage`.
- Qualification and separate per-defect recall and finding-precision metrics.
  A valid result is not necessarily a correct judgment.

In the manifest, a null output or prompt limit means no finite client limit;
null task budgets mean unbounded. Null sampling means no client override, not a
known server policy. Server-side context and output restrictions can still apply.
The configured model alias does not prove which underlying model a broker routed.

A curator may add `alsoAt` ranges to a known review defect for alternative
citations of that **same** verified defect. These ranges do not add another
defect to the denominator. Preserve the original set and reports and version
evidence-backed expectation changes.

The current set validation is structural, including validation of `alsoAt`
ranges. The four per-case scorer checks and rejected-case accounting described
in [ADR 0027](adr/0027-replay-cases-are-validated.md) are not implemented by
`validateSet`. A matching location alone does not establish semantic correctness.
The public-set builder preserves the complete current issue body, but does not
reconstruct issue-time discussion or verify labels.

For interpretation of the observed runs and the proposed next experiments, see
[evidence-led debugging research](research/AGENT-HARNESS-EVALUATION.md).
