# Beads and Dolt: would a versioned work graph help Warden's design?

**Question (owner, 2026-12-04):** "if a beads and dolt based graph would help any with our design approach, what benefits and drawbacks would it add".
**Researched:** 2026-12-04.
**Confidence:** HIGH for what Beads and Dolt are and how they store and sync data today (read from the Beads repository's own README, docs, release notes, go.mod and issue tracker, and from Dolt's own docs and API; the version, licence, mode and sync facts were each read at the source). MEDIUM for how Dolt's merge and durability behave in practice (documented, with two open user bug reports against Beads; **nothing was installed or run here**). LOW for every estimate of benefit to Warden: the Beads project publishes no outcome measurement of its own, and no source read measures a work graph or a Dolt store for issue triage or code review.

> **Status: PROPOSED.** Nothing here changes code, an ADR or the PRD. No ADR is justified by this evidence (see "Verdict"). The index lines for [SUMMARY](SUMMARY.md) and the README are given in the hand-off, not applied here.

This note builds on, and does not repeat, the "Would a codebase database help?" section of [TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md](TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md#would-a-codebase-database-help) (no persistent codebase store until an ablation says a fact class moves a miss class).

---

## Short answer

Beads is an issue tracker for a coding agent's own tasks, and Dolt is a versioned SQL database underneath it. Neither is a code graph. Of the four uses the owner could mean, only one fits at all: Beads as private tooling for the owner's own coding agents on this repository (use 4), and that sits outside Warden's product. Beads or Dolt as Warden's ledger (use 1) collides with three recorded rules and the selected inbox mechanism. Dolt as the store for decisions and replay data (use 2) adds history Git already gives and a retention problem Warden's PRD forbids. Dolt as a codebase graph store (use 3) is the Fraser question again with a heavier engine and the same missing measurement.

---

## 1. What Beads and Dolt are (verified, 2026-12-04)

| Fact | Finding | Source | Status |
|---|---|---|---|
| What Beads is | "Distributed graph issue tracker for AI agents, powered by Dolt"; replaces markdown plans with a dependency-aware graph for coding agents | [README.md:3, 15](https://github.com/gastownhall/beads/blob/main/README.md#L3) | Verified (vendor's own description) |
| Where it lives | `steveyegge/beads` now resolves to `gastownhall/beads` (GitHub API `full_name`); go.mod still says `module github.com/steveyegge/beads`. Created 2025-10-12, pushed 2026-12-04. About 29,400 stars; 1,094 open and 1,962 closed issues (search API) | `gh api repos/steveyegge/beads`; [go.mod:1](https://github.com/gastownhall/beads/blob/main/go.mod) | Verified |
| Licence | MIT | GitHub API `license.spdx_id`; README badge line 7 | Verified |
| Version | Latest stable **v1.3.4** (2026-11-04). Four pre-releases v1.4.0-rc.1 to rc.4 (2026-11-12 to 2026-11-20), none stable since | `gh api repos/gastownhall/beads/releases` | Verified |
| Upgrade risk | "1.4.0 is a one-way upgrade. Back up first." Schema moves to v74; 1.3.x then refuses the database. Same notes list a 1.4.0 regression that can lose label edits on `bd github sync` and a server-mode `bd doctor` version mismatch | [v1.4.0-rc.1 release body](https://github.com/gastownhall/beads/releases/tag/v1.4.0-rc.1) | Verified (release text) |
| Storage | Dolt only. `.beads/issues.jsonl` is "an export for viewers and interchange, not the source of truth or a backup". SQLite appears only as a legacy migration source | [README.md:160-173](https://github.com/gastownhall/beads/blob/main/README.md#L160); [sync-concepts.md:6-37](https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md#L6); [dolt.md:267](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L267) | Verified |
| Embedded mode (default) | Dolt in-process, data in `.beads/embeddeddolt/`, **single writer, file-locked**. Each `bd` call starts the engine. "database is locked" is the documented symptom; the remedy is server mode | [dolt.md:301-317, 920-925](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L301) | Verified |
| Server mode | External `dolt sql-server`, concurrent writers, data in `.beads/dolt/`. Needs a `dolt` CLI and server of **2.6.0 or newer**; bd refuses older ones. Proxied-server and an experimental HTTP backend (`bd serve`, `bd connect`) also exist; the HTTP backend is "EXPERIMENTAL: pin an exact beads version" and "not a byte-for-byte mirror" of local mode | [dolt.md:45-62](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L45); [README.md:215-361](https://github.com/gastownhall/beads/blob/main/README.md#L215) | Verified |
| Sync model | `bd dolt push` / `bd dolt pull` to `refs/dolt/data` on the project's git remote (the same `origin`), separate from `refs/heads/*`. Fresh clones run `bd bootstrap`. JSONL import is "upsert-only", so it must not replace a pull | [sync-concepts.md:11-37](https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md#L11); Dolt's own [remotes page](https://www.dolthub.com/docs/concepts/dolt/git/remotes) confirms git remotes use `refs/dolt/data` | Verified |
| Merge model | Dolt "does a cell-wise merge of data"; merging is a storage-layer operation. Beads adds hash IDs (`bd-a1b2`) so two agents creating issues cannot mint the same ID | [Dolt merge docs](https://www.dolthub.com/docs/concepts/dolt/git/merge); [README.md:62-64](https://github.com/gastownhall/beads/blob/main/README.md#L62); [faq.md](https://github.com/gastownhall/beads/blob/main/docs/reference/faq.md) (hash IDs and cell-level merge) | Documented, **not tested here** |
| Schema | Relational: issues, dependencies, labels, comments, events, config tables from migration `0001` to `0006` onward (172 migration files in `internal/storage/schema/migrations`); schema v74 at 1.4.0 | [migrations tree](https://github.com/gastownhall/beads/tree/main/internal/storage/schema/migrations); rc.1 notes | Verified (names and count) |
| Dependency and ready-work semantics | `bd ready` lists issues whose blocking dependencies are all closed. Blocking types: `blocks`, `parent-child`, `conditional-blocks`, `waits-for`. Cycles are rejected at write time. Deferring a parent hides its children. Cross-repo `external:` references block until a labelled issue closes | [dependencies.md:56-63, 98, 159-178](https://github.com/gastownhall/beads/blob/main/docs/core-concepts/dependencies.md#L56); [README.md:73, 90-96](https://github.com/gastownhall/beads/blob/main/README.md#L90) | Verified |
| Claiming | `bd update <id> --claim` "atomically" sets assignee and in-progress. The atomicity is inside one Dolt database or server; across clones it is a merge, not a lock. The 1.4 roadmap lists compare-and-swap (`expectedRevision`) as work in progress behind a flag | [README.md:75](https://github.com/gastownhall/beads/blob/main/README.md#L75); [ROADMAP.md:25-45](https://github.com/gastownhall/beads/blob/main/ROADMAP.md#L25) | Verified (claim); the cross-clone reading is this note's inference from the sync model |
| Worktrees | All worktrees of one repository share one `.beads` unless `BEADS_DIR` or a `.beads/redirect` overrides it. Issue data is not committed to the current branch | [worktrees.md:8-60](https://github.com/gastownhall/beads/blob/main/docs/reference/worktrees.md#L8) | Verified |
| CLI and MCP surface | `bd create/ready/update/close/dep/show/list/search/defer/prime/remember/recall/setup/hooks/connect/serve/dolt/github/backup/prune/purge/rules`. A separate Python `beads-mcp` server wraps the CLI; its own doc says "Prefer CLI + hooks when shell is available" | [README.md:69-80, 362-378](https://github.com/gastownhall/beads/blob/main/README.md#L69); [mcp-server.md:6-12](https://github.com/gastownhall/beads/blob/main/docs/integrations/mcp-server.md#L6) | Verified |
| Footprint | The `bd` release archive for macOS arm64 is 48.6 MB (Dolt engine linked in); embedded mode needs no separate Dolt install. Server modes need the pinned Dolt CLI | `gh api repos/gastownhall/beads/releases/tags/v1.3.4` asset list; [dolt.md:19-20, 45-62](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L45) | Verified |
| Platforms | macOS, Linux, Windows, FreeBSD (and Android arm64 binaries) | [README.md:5](https://github.com/gastownhall/beads/blob/main/README.md#L5); release assets | Verified |
| What Dolt is | Apache-2.0; "Git versions files, Dolt versions tables"; MySQL-compatible; branch, merge, diff, log, push, pull. Rows live in content-addressed prolly trees, so storage grows with what changed. History tables (`dolt_log`, `dolt_diff`, `dolt_history_<table>`, `dolt_blame_<table>`). Latest release v2.8.0 (API, 2026-12-05 UTC); Beads pins **2.6.0** | [What is Dolt](https://www.dolthub.com/docs/introduction/what-is-dolt); [prolly-tree article](https://www.dolthub.com/blog/2020-04-01-how-dolt-stores-table-data/); [system tables](https://www.dolthub.com/docs/reference/sql/version-control/dolt-system-tables); `gh api repos/dolthub/dolt` | Verified |
| The project's own boundary | "Beads should not become a storage engine"; orchestration (assignment, model choice, retries) stays outside; per-issue extras go in metadata | [engdocs/PROJECT_CHARTER.md, Storage Boundary and Orchestration Boundary](https://github.com/gastownhall/beads/blob/main/engdocs/PROJECT_CHARTER.md) | Verified |

### Claimed against measured

| Claim | Where made | What was found |
|---|---|---|
| "Zero Conflict": hash IDs prevent merge collisions in multi-agent, multi-branch work | README.md:64 | True of IDs only. A data-level loss is reported open: with two clones, `bd sync` dropped a clone's own comment when both edited one issue ("auto-merge last-write-wins"), with a shell reproduction ([#7757](https://github.com/gastownhall/beads/issues/7757), open, opened 2026-10-21). **Reproduction not run here.** |
| Cell-level merge resolves concurrent changes automatically | README.md:62; faq.md | Documented by Dolt. Not measured by either project in anything read. Dolt 2.6.0's merge-base handling changed (criss-cross merges now use a virtual base; "some merges that 2.5.x completed silently now" differ, [dolt.md:185-187](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L185)). |
| Dolt provides "crash safety" | PROJECT_CHARTER.md | A user reports data loss in shared-server mode on SIGKILL, OOM or power loss after 13 days of use, because `dolt_transaction_commit` defaults off ([#4443](https://github.com/gastownhall/beads/issues/4443), open, opened 2026-06-17; user-reported, not reproduced here). |
| "Memory decay" compaction saves context | README.md:65 | No measurement found. Not evaluated. go.mod lists `github.com/anthropics/anthropic-sdk-go`; the compaction feature is the likely user, **not verified** (see "What not to take"). |
| Beads improves long-horizon agent work | README.md:15 | **No outcome measurement found** in the README, the docs pages above, the FAQ or the roadmap. The only numbers the maintainers publish are engine-regression counts for Dolt versions (0 of 500 on 2.6.0; 31 of 600 on the 2.3.1 positive control, [dolt.md:165-185](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L165)), which measure a Dolt bug, not agent benefit. The `engdocs/` tree was not searched exhaustively. |
| Maturity | Thoughtworks Radar entry, November 2026, reported moving Beads to Trial and noting Dolt as its only backend and that an HTTP API, work leases and store-to-store sync make it "heavier than the lightweight tracker it started as" | **Secondary, from a search-result snippet; the page was not opened.** Treat as a lead. |
| Origin story | Yegge's launch post (Medium, reported 2025-10-13) | **Not read**: the fetch returned HTTP 403. Dates are from search snippets only. |

---

## 2. Warden's rules that any such store would touch

| Rule | Where recorded | Why it matters here |
|---|---|---|
| One Warden-owned ledger comment per item is authoritative; labels are a projection; "do not create a competing repository ledger file" | [PRD §4](../prd/0001-warden-of-the-gate.md) (lines 114-118, 173); [ADR 0012:13-19](../adr/0012-serialized-actions-state-writer.md) | A second source of truth for item state is the thing the design forbids. A Dolt ref on the repository remote is not a file in the tree, but it is a competing ledger in the sense of the rule. |
| Bookkeeping continues while the Mac is off; Actions is the shared writer | [PRD §2, line 54](../prd/0001-warden-of-the-gate.md); ADR 0012:9 | Embedded Dolt is single-writer on one machine. Any shared store must be reachable from Actions. |
| Serialized writer with a label-epoch lease, fenced writes, receipts; "needs only `issues: write`; no database, no repository ledger file, no contents-write authority" | [ADR 0012:25-27](../adr/0012-serialized-actions-state-writer.md) (selected `PROOF-inbox` mechanism) | The chosen mechanism was picked precisely to avoid a database and contents-write. Pushing `refs/dolt/data` is a git push, which needs contents write (inference from how git remotes work; the Warden App ceiling excludes it, see ADR 0013 Consequences, line 32). |
| No distributed compare-and-swap is claimed; a stale write is detected and repaired, not silently merged | [PRD §4, line 168](../prd/0001-warden-of-the-gate.md); ADR 0012:39 | Dolt's merge is the opposite posture: automatic cell-level resolution, with last-write-wins on the same cell. |
| Tool-less or bounded sessions; Warden builds prefetched context, the session does not query a store | [ADR 0013:20-26](../adr/0013-code-lookup.md); [ADR 0029:35-36](../adr/0029-graph-lookup-for-triage-review-implement.md); [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md) | Beads' own workflow wants the agent to call `bd ready`, `bd show`, `bd remember` as tools. Under ADR 0030 every tool is a new configuration that must qualify by replay. |
| Warden's earlier prose and all issue and PR text are untrusted context, never instructions or evidence | [PRD §3, line 86](../prd/0001-warden-of-the-gate.md) | A store of issue text re-read by later sessions, or `bd prime` injecting stored "memories" into a session, is the injection path this rule blocks. |
| Local-first, no unbudgeted per-token spend; maintainer-operated Mac; protected 0700/0600 local state | [ADR 0004:13-15](../adr/0004-local-first-open-harness-runtime.md); [`InstanceStorage`](../../packages/warden/src/storage/instance.ts) (line 32) | A new engine is new footprint and new state to protect, and any feature that calls a hosted model (see compaction) needs a budget. |
| Retain decision history until explicit removal; raw transcripts 30 days; purge and export controls | [PRD §9 retention, line 462](../prd/0001-warden-of-the-gate.md) | Versioned storage keeps old rows by design; purging is a history rewrite, not a delete. |
| Replay sets carry a digest; splits are deterministic by case ID; an observed split is not a holdout | [replay-reference.md:10-17, 40](../replay-reference.md); [ADR 0029:38](../adr/0029-graph-lookup-for-triage-review-implement.md) | Evaluation data is already versioned by hash. |
| Measured, not estimated | [ADR 0018](../adr/0018-measured-not-estimated.md); [ADR 0029 bar, line 38](../adr/0029-graph-lookup-for-triage-review-implement.md) | Any adoption needs its own arm and a falsifier. |

What the state code does today, for contrast: the ledger is a typed JSON object (`Ledger`, [`state/model.ts:78-83`](../../packages/warden/src/state/model.ts)) encoded into one comment with an optional writer-held HMAC and a hard size check ([`writer/protocol.ts:53, 59-62`](../../packages/warden/src/writer/protocol.ts)); writer mutual exclusion is atomic label creation ([`writer/lease.ts:11-12`](../../packages/warden/src/writer/lease.ts)); local state is plain JSON and JSONL files, including the append-only decision corpus ([`storage/instance.ts:53, 67-72`](../../packages/warden/src/storage/instance.ts)). There is no local database.

---

## 3. The four uses, assessed separately

### Use 1. Beads as Warden's work, issue and claim ledger, replacing the comment ledger and local state

**What it would be.** Each item Warden governs becomes a bead; claim becomes `bd update --claim`; blocked and ready come from `bd ready`; state and sync move to Dolt.

**Possible benefits (real, but small against the cost).**
- A real dependency graph with cycle rejection and a ready-work query. Warden's PRD has `blocked` with a stored reason ([PRD §4, Canonical state](../prd/0001-warden-of-the-gate.md)) but no dependency edges between items.
- Inside one Dolt server, genuine transactions: a stronger claim primitive than the label-epoch lease, which has a documented residual window ([ADR 0012, Selected mechanism, "Known residual window"](../adr/0012-serialized-actions-state-writer.md)).
- History and blame on every ledger change, and `dolt diff` between two points.

**Drawbacks.**
- **Breaks the selected writer.** The `PROOF-inbox` design needs only `issues: write` and has 17 of 17 scenarios passing offline and live ([ADR 0012:25-27](../adr/0012-serialized-actions-state-writer.md)). Beads' cross-machine channel is a git push of `refs/dolt/data`, which needs more authority than the App ceiling grants, and a runner would need the `bd` binary (48.6 MB), a Dolt history clone and `bd bootstrap` on every run.
- **Reachability.** Embedded mode is one writer on one machine ([dolt.md:301-317](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L301)). The server mode that allows several writers needs an always-on Dolt server reachable from Actions. That contradicts "continue while the Mac is off" unless Warden operates a server, which is a new service with its own credentials (ADR 0011) and no fit with the Mac-only MVP ([PRD §2](../prd/0001-warden-of-the-gate.md)).
- **Wrong merge posture.** Automatic cell-level merge with last-write-wins on a cell (see #7757) is what Warden's fail-closed, detect-and-repair design avoids. ROADMAP.md:25-45 shows compare-and-swap is still a flagged work in progress.
- **Competing ledger.** Beads data would sit beside the comment ledger, or replace it and lose the contributor-visible, GitHub-native record that PRD §1 and §4 rely on (a contributor can read the ledger comment; nobody can read `refs/dolt/data` without Dolt).
- **Data-model mismatch.** Beads status is open, in progress, closed, plus labels and metadata. Warden has 8 issue states, 7 PR states, facets, leases, an `ops` receipt log and an HMAC. The Beads charter says extras go in metadata; Warden would be rebuilding its ledger inside a metadata column.
- **Injection surface.** Stored issue text is re-served to sessions by design (`bd prime`, `bd remember`), against PRD §3 line 86.
- **Staleness and state-skew.** Schema v74 is a one-way upgrade and an older binary refuses a newer schema ([README.md:178-200](https://github.com/gastownhall/beads/blob/main/README.md#L178)). PRD §10 line 478 already requires CLI and Actions workflows to agree on a ledger schema version; Beads would add a second, independent version pair.
- **Maturity.** Stable 1.3.4 is a month old; 1.4.0 is on its fourth release candidate with a known label-loss regression in sync.

**Warden rules touched:** serialized writer, no competing ledger, contents-write, local-first, injection, staleness, footprint. **Not touched favourably:** determinism (merge outcomes depend on Dolt version, see the 2.6.0 merge-base note).

**Smallest experiment (ADR 0018 style), only if the owner insists.** Reuse the `proof/inbox` harness: two clones and one Actions runner each increment a counter field on one bead through `bd dolt push/pull` over a git remote, 18 increments as in ADR 0012's proof, and count lost updates. Success needs 0 lost updates without a lease; the inbox mechanism measured 11 lost without the lease and 0 with it.
**Falsified if:** any update is lost, or the push needs a credential beyond `issues: write`, or the runner needs more than the pinned binary to participate. The second is already predicted, so the first run is expected to end the question.

**Verdict: No.** The design already chose a mechanism that avoids exactly this store, and the evidence does not show a defect in that mechanism that Beads would cure.

### Use 2. Beads or Dolt as the store for design decisions, ADR and PRD traceability, replay cases and outcomes

**What it would be.** The decision corpus, replay sets, run results and per-case outcomes become tables in a Dolt database, with Beads-style links ("supersedes", "relates-to") between decisions, ADRs and cases. Branches would hold experimental configurations.

**Possible benefits.**
- Row-level diff and blame across versions of evaluation data (`dolt_diff`, `dolt_history_<table>`, `dolt_blame_<table>`), and `AS OF`-style queries ("what did this case say when run N scored it"). Git's line diff of a JSON set is coarser, though already adequate for a set of this size.
- Branches map cleanly onto ADR 0022's "new configuration starts paused": one branch per configuration under test.
- A queryable link from a decision to the cases and outcomes that motivated it, if the owner wants traceability beyond Markdown cross-references.

**Drawbacks.**
- **Git already does the versioning.** Replay sets are JSON with a SHA-256 digest recorded in every report ([replay-reference.md:40](../replay-reference.md)); splits are deterministic by case ID ([line 17](../replay-reference.md)). The 64-case set is far below the size where a database changes anything.
- **Retention conflict.** The PRD keeps decisions until explicit removal and gives transcripts a 30-day purge ([PRD §9, line 462](../prd/0001-warden-of-the-gate.md)). A versioned store keeps deleted rows in history; Beads ships `bd prune` and `bd purge` and documents that garbage collection can reclaim nothing in some states ([dolt.md:539-640](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md#L539)). Whether Dolt can truly purge a row from all history was **not verified here**.
- **Sensitivity.** Replay cases hold real issue and PR text from the pilot repository. A Dolt remote is a second place that text lives and a second thing to keep private. `InstanceStorage` today guarantees 0700/0600 and redaction from the first write ([`instance.ts:29-31, 57-65`](../../packages/warden/src/storage/instance.ts)); a Dolt directory would need the same guarantee proven.
- **Provenance still needs discipline, not technology.** The leakage risk in the PRD (an observed split is not a holdout) comes from who looked at which cases, which a commit log can record only if every read is logged.
- **A new engine and a second schema** for data that today is three file formats.
- **Beads adds nothing here.** Its issue model is for tasks, not evaluation records; the useful part is Dolt.

**Warden rules touched:** retention and purge, local-first and footprint, injection (stored decision text re-read by sessions, [PRD §3 line 86](../prd/0001-warden-of-the-gate.md)), determinism and replay (positively: a commit hash can pin a data version, but the replay digest already does), staleness (none new).

**Smallest experiment.** Load the current replay set and `decisions.jsonl` into a throwaway local Dolt database with the `dolt` CLI only (no Beads). Pose the five questions the owner actually asks of this data (what changed between two set versions; which cases changed label; every score a case has had across runs; which cases were in the dev split at run N; which decisions touch a given ADR). Answer each both ways: Dolt SQL, and `git log -p` plus `jq` on the existing files. Record time and lines of query for each.
**Falsified if:** `git` plus `jq` answers four or more of five in comparable effort, or if a Dolt purge of one row cannot be shown to remove it from history. Needs a Dolt download (an owner decision, not made here).

**Verdict: Not now.** A plausible but unmeasured convenience, with a retention conflict that must be resolved before any real data goes in.

### Use 3. A Dolt-backed codebase or knowledge graph feeding Triage and Review context

**What it would be.** Symbols, edges, ownership and history in Dolt tables, one Dolt commit per Git commit, feeding the ADR 0029 lookup.

**Possible benefits.**
- Dolt's version graph gives revision binding for free in principle: ADR 0029's rule that every answer is for one commit ([line 35](../adr/0029-graph-lookup-for-triage-review-implement.md)) maps to a Dolt commit.
- `dolt diff base head` on an edges table would be a direct, derived "what this PR adds and removes" view, the kind of Warden-computed boundary reach PRD [F] wants beside the author's own claim.
- Structural sharing keeps repeated snapshots cheap, per Dolt's own description of prolly trees (not measured on a code graph).

**Drawbacks.**
- **Dolt is not a graph or an indexer.** [CODE-INTELLIGENCE-OPTIONS.md:16](CODE-INTELLIGENCE-OPTIONS.md) said the same of Omnigraph: a store needs an extractor, a symbol resolver, revision tracking and a lookup adapter, which are the hard parts. Beads is irrelevant to this use; it holds tasks, not code.
- **The measurement is missing, and it is the Fraser verdict.** ADR 0029's bar (beat the patch alone and the ADR 0013 pack on the same model, harness and settings) has not been run; the one pack run on replay was negative (2 of 14 known defects with it, 6 of 14 without; [ADR 0029 context](../adr/0029-graph-lookup-for-triage-review-implement.md)). A third layer cannot be judged before the first two have a number.
- **Cheaper alternatives already store a graph.** CodeGraph (SQLite, tree-sitter) and gsd-atlas are the candidates in [MCP-CANDIDATES-FOR-WARDEN.md](MCP-CANDIDATES-FOR-WARDEN.md); Dolt would replace a store whose size and staleness are not the stated problem.
- **Footprint and staleness.** A Dolt engine plus a per-commit index to build and keep current; a stale or wrong-revision answer must be refused, not guessed (ADR 0029:35).
- **Injection.** Code comments and strings are untrusted text; they would be stored and re-served.
- **Recursive queries are unverified.** Whether Dolt's SQL handles the transitive closure queries a call-graph needs at useful speed was not read.

**Warden rules touched:** tool-less sessions (acceptable only if Warden prefetches, ADR 0029:36), staleness, footprint, injection, determinism and replay (positive if revision-bound).

**Smallest experiment.** None specific to Dolt yet. Run the ADR 0029 arms with an existing SQLite-backed provider first. Only if a graph arm clears the bar, compare "base graph minus head graph from two SQLite indexes" against "Dolt diff" on build time, disk size and result equality.
**Falsified if:** the graph arm does not clear ADR 0029's bar (Dolt is then moot), or two indexes give the same diff at similar cost (Dolt adds no capability).

**Verdict: No, and not a candidate for the ADR 0029 arms.** It is an implementation choice behind a benefit nobody has measured.

### Use 4. Beads as the tool the owner's own coding agents use to track this repository's work (outside Warden's product)

**What it would be.** `bd` in the owner's development workflow for building Warden, in place of the Markdown backlog and handoff files ([`docs/backlog/`](../backlog/), [`docs/handoff/`](../handoff/)) and ad hoc agent notes.

**Possible benefits.**
- A dependency-aware ready list and atomic claim for several agents working in parallel worktrees, which is the situation this repository is in (worktrees share one `.beads`, [worktrees.md:8-60](https://github.com/gastownhall/beads/blob/main/docs/reference/worktrees.md#L8)).
- It is the use the tool was built for; the community reach (about 29,400 stars) means documented patterns exist, though that is popularity, not evidence of effect.
- `--stealth` and `BEADS_DIR` keep it out of the repository entirely ([README.md:98, 221-248](https://github.com/gastownhall/beads/blob/main/README.md#L98)).
- Zero effect on Warden's product rules: nothing in it runs in a Warden session.

**Drawbacks.**
- **Overlap with what the owner already runs.** Memtrace fleet intents and leases, the work-journal skill, the MEMORY.md index and the Markdown backlog all hold task or decision state; `bd remember` and `bd prime` would be another. More memory systems is not free: agents get more to read, and the AGENTS.md study in the Fraser note found context files do not generally help ([Fraser §"What code-intelligence work has measured"](TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md)).
- **Concurrency.** Embedded mode is a file lock, so parallel agents in several worktrees meet "database is locked"; the fix is server mode, which brings the pinned Dolt CLI and a process to keep alive. A shared-server mode writing runtime files into worktrees is reported to block `bd worktree remove` ([#7995](https://github.com/gastownhall/beads/issues/7995), open).
- **It edits agent configuration.** `bd init` creates or updates `AGENTS.md` and installs Claude Code, Codex and Cursor integrations unless told otherwise ([README.md:45](https://github.com/gastownhall/beads/blob/main/README.md#L45)); `bd setup claude` installs hooks and settings. The PRD treats those paths as human-gate paths for governed repositories ([PRD owner decision, line 631](../prd/0001-warden-of-the-gate.md)), and the owner's existing hooks (CodeGraph, Memtrace) would sit beside Beads' hooks.
- **Churn.** A one-way schema upgrade is coming; the stable channel will not offer the release candidate.
- **No measured benefit exists** for the tool's central claim, and a task list agents do not consult does nothing (gsd-atlas agents used their tool in 38% of sessions, [ADR 0029 context](../adr/0029-graph-lookup-for-triage-review-implement.md)).

**Warden rules touched:** none of the product rules. It touches the owner's development process only.

**Smallest experiment.** One week on this repository, embedded mode, `--stealth`, with the unfinished items of [`BUILD-BACKLOG-2026-11-27.md`](../backlog/BUILD-BACKLOG-2026-11-27.md) as beads and `bd setup` skipped so no hook or AGENTS.md is written. Count: lock errors across parallel worktrees; times an agent started work that was already done or blocked; agent sessions that never called `bd ready`; wall-time overhead of `bd` calls.
**Falsified if:** any lock error appears in ordinary two-worktree use, or the agents ignore `bd ready` in more than half the sessions, or the owner prefers the Markdown backlog after the week.

**Verdict: The only plausible fit; trial as private tooling at the owner's discretion.** It needs no Warden doc change, and the owner alone chooses tools.

---

## 4. Verdict and ranking

| Rank | Use | Verdict | Cost of the test | Why this rank |
|---|---|---|---|---|
| 1 | 4. Beads for the owner's own agents | **Trial, optional, outside Warden** | One week, no download beyond `bd` | Fits the tool's purpose; touches no product rule; benefit unmeasured |
| 2 | 2. Dolt for decisions and replay data | **Not now; one cheap bake-off if wanted** | An afternoon plus a Dolt download | Plausible convenience; Git and digests already cover it; retention conflict is open |
| 3 | 3. Dolt-backed codebase graph | **No; ride the ADR 0029 arms first** | None specific | Missing measurement dominates; Dolt is not the hard part |
| 4 | 1. Beads or Dolt as the ledger | **No** | Existing `proof/inbox` harness | Contradicts ADR 0012's selected mechanism, contents-write ceiling and no-competing-ledger rule |

**Benefits worth keeping in mind.** A dependency graph with cycle rejection and ready-work is a good primitive; Dolt's table-level diff and blame are genuinely stronger than Git's for tabular data; hash IDs solve a real ID-collision problem.
**Drawbacks that decide it.** Reachability from Actions with the Mac off; a push channel that needs more authority than the App ceiling; last-write-wins merge against fail-closed state; retention that cannot be purged by delete; an engine of tens of megabytes and a one-way schema treadmill; stored text re-served to sessions.

**ADR or PRD change: none proposed.** No evidence here justifies an ADR. Declining a tool is not a decision the repository records for other tools (ADR 0030 covers MCP servers only). If the owner wants the "no" recorded, a single sentence under the Fraser note's "Would a codebase database help?" verdict would do, not a new ADR. **Not applied.**

---

## 5. What not to take, even if a use is adopted

- **`bd remember` and `bd prime` memories injected into a session.** Persistent prose served back to a model is untrusted context by PRD §3 line 86; it would also enter the configuration that replay qualifies (ADR 0030).
- **Compaction ("memory decay").** It summarizes old closed tasks with a model. go.mod lists the Anthropic Go SDK; whether compaction calls it, and whether it can be pointed at a local endpoint, was not verified. Under ADR 0004 a hosted per-token call needs an approved budget.
- **`bd github sync`.** A second two-way synchronisation between a store and GitHub issues, with a recorded label-loss regression in 1.4.0 and rename-handling caveats ([README.md:379-412](https://github.com/gastownhall/beads/blob/main/README.md#L379); rc.1 notes). Warden's GitHub effects go through one writer.
- **The HTTP backend and `bd serve`.** Experimental and "not a byte-for-byte mirror" of local mode.
- **Mail delegation and any configurable command execution** (`mail.delegate`, credential commands): [README.md:147-150](https://github.com/gastownhall/beads/blob/main/README.md#L147) shows the project itself restricts where these are read from, which is a sign they are an execution surface.
- **Telemetry and tracing.** rc.3 notes that issue content "is no longer exported in trace output", which implies a tracing path exists. Its default and opt-out were not checked; check before any use near private text.
- **`bd init` defaults** that write AGENTS.md and install hooks in a repository (use `--stealth` and `--skip-agents`).
- **Federation and cross-repo `external:` dependencies**: not relevant to a one-repository instance ([PRD TL;DR](../prd/0001-warden-of-the-gate.md)).

---

## 6. Open owner decisions

1. **Use 4:** does the owner want the one-week stealth trial of Beads on this repository (private tooling, no Warden doc change)? Needs a binary download (about 48.6 MB for macOS arm64) and the owner's say-so.
2. **Use 2:** does the owner want the afternoon Dolt-versus-`git`+`jq` bake-off on the replay set and decision corpus? It needs a Dolt download and an answer on whether replay data may touch a second store.
3. **Record the no:** a sentence under the Fraser verdict (not an ADR), or nothing.
4. **Retention:** if Dolt were ever used for the decision corpus, does explicit removal mean removal from history? The PRD wording ([§9, line 462](../prd/0001-warden-of-the-gate.md)) implies yes; a versioned store makes that expensive.

---

## What could not be checked

- **Nothing was installed or run**: no `bd`, no `dolt`. Every behavioural statement (merge, claim, lock, durability) is documentation or an open issue report, including #7757 and #4443, neither reproduced.
- Yegge's launch post (HTTP 403) and the Thoughtworks Radar page (search snippet only) were not read.
- Dolt's conflict rules and `dolt_conflicts`, recursive-CTE support and performance, and whether a row can be fully purged from history were not read.
- Whether Beads compaction calls a hosted model, and the telemetry default, were not traced in source.
- The `engdocs/` design documents (including the HTTP divergence ledger) were not read in full.
- Whether a git push of `refs/dolt/data` needs contents write on a GitHub App token was inferred from how git pushes work, not tested; the inbox proof's own limits are in [ADR 0012:39](../adr/0012-serialized-actions-state-writer.md).
- Beads' star and issue counts and the Dolt release dates are API values read on 2026-12-04 and move daily.

## Sources

- Beads: [README](https://github.com/gastownhall/beads/blob/main/README.md), [dolt.md](https://github.com/gastownhall/beads/blob/main/docs/architecture/dolt.md), [sync-concepts.md](https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md), [dependencies.md](https://github.com/gastownhall/beads/blob/main/docs/core-concepts/dependencies.md), [worktrees.md](https://github.com/gastownhall/beads/blob/main/docs/reference/worktrees.md), [mcp-server.md](https://github.com/gastownhall/beads/blob/main/docs/integrations/mcp-server.md), [faq.md](https://github.com/gastownhall/beads/blob/main/docs/reference/faq.md), [ROADMAP.md](https://github.com/gastownhall/beads/blob/main/ROADMAP.md), [PROJECT_CHARTER.md](https://github.com/gastownhall/beads/blob/main/engdocs/PROJECT_CHARTER.md), [go.mod](https://github.com/gastownhall/beads/blob/main/go.mod), [releases](https://github.com/gastownhall/beads/releases), issues [#7757](https://github.com/gastownhall/beads/issues/7757), [#4443](https://github.com/gastownhall/beads/issues/4443), [#7995](https://github.com/gastownhall/beads/issues/7995). All read 2026-12-04 at `main` and the tags named.
- Dolt: [repository and licence](https://github.com/dolthub/dolt), [What is Dolt](https://www.dolthub.com/docs/introduction/what-is-dolt), [merge](https://www.dolthub.com/docs/concepts/dolt/git/merge), [remotes](https://www.dolthub.com/docs/concepts/dolt/git/remotes), [system tables](https://www.dolthub.com/docs/reference/sql/version-control/dolt-system-tables), [how Dolt stores table data](https://www.dolthub.com/blog/2020-04-01-how-dolt-stores-table-data/). The docs pages were read through a page-summarising fetch tool, so wording is paraphrase.
- Secondary, not opened: Thoughtworks Technology Radar entry on Beads (November 2026), Yegge's launch post.
- Warden: [PRD](../prd/0001-warden-of-the-gate.md), [GLOSSARY](../../GLOSSARY.md), ADRs [0004](../adr/0004-local-first-open-harness-runtime.md), [0005](../adr/0005-releasable-and-configurable-per-repo.md), [0009](../adr/0009-factory-product-boundary.md), [0011](../adr/0011-credential-controller.md), [0012](../adr/0012-serialized-actions-state-writer.md), [0013](../adr/0013-code-lookup.md), [0018](../adr/0018-measured-not-estimated.md), [0029](../adr/0029-graph-lookup-for-triage-review-implement.md), [0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md); [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md), [Fraser note](TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md), [MCP-CANDIDATES-FOR-WARDEN](MCP-CANDIDATES-FOR-WARDEN.md), [replay-reference](../replay-reference.md); source files [`state/model.ts`](../../packages/warden/src/state/model.ts), [`writer/protocol.ts`](../../packages/warden/src/writer/protocol.ts), [`writer/lease.ts`](../../packages/warden/src/writer/lease.ts), [`storage/instance.ts`](../../packages/warden/src/storage/instance.ts).
