# Talk Research: "The New Job of the Data Team Is Providing Context to AI" — George Fraser, Fivetran

**Source:** AI Engineer Code Summit 2026 (San Francisco), Day 1, Tuesday 10 November 2026, 2:20 to 2:45 pm (https://aiewf.app/sessions/s0020). Posted on the AI Engineer YouTube channel on 2026-12-01, length 27:21.
- Video: https://www.youtube.com/watch?v=sMkeP2FQWbc
- Re-upload: https://www.youtube.com/watch?v=jluFLznjXSo, posted 2026-12-05 (the original above was posted 2026-12-01). Same 1641 s duration and same description. About 97% of its distinct caption words also appear in this note's transcript copy; that is a similarity measure, not a diff, and the two were not compared line by line.
- Transcript: [sources/fraser-data-team-context-for-ai-transcript.md](sources/fraser-data-team-context-for-ai-transcript.md). No caption times could be read, so this note cites its segment labels **[S1]** to **[S10]**, which follow the chapter list in the video description.

**Speaker:** George Fraser, CEO and co-founder of Fivetran, CEO of Fivetran + dbt Labs since the merger closed on 1 June 2026 (Fivetran press release, 2026-06-01). He sells the ingestion and modelling layers the talk recommends, so every "you do not need to buy X" in it is also a pitch for his own product line.
**Researched:** 2026-12-01.
**Confidence:** HIGH for what the talk claims (full transcript read; captions are auto-generated, one copy only). MEDIUM for how the lessons carry to Warden: the talk is about analytics agents answering questions over a data warehouse, not about code review or issue triage, and its evidence is one five-hour demo plus other companies' blog posts. It reports no accuracy numbers of its own.

> **Status: PROPOSED.** Nothing here changes code. One measurement variant is added to [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) (marked there). Since the validation pass of 2026-12-04 the ADR 0028 variant is a four-arm ladder and PRD §11 carries a replay leakage rule (**[D]**), both proposed; see "Validation 2026-12-04" at the end of this note.

---

## Why this talk matters to Warden now

The owner's working view since the 2026-11-28 replay baseline is that prompting, guardrails and context, not the model, are what to fix. [The Coyle note](TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md) covered guardrails. Fraser's talk is about the third item, context: what an agent is given to look at before it answers, and who owns it.

His claim, stripped of the data-warehouse detail, is that an agent pointed at a pile of unmapped sources gives poor answers, and the fix is a short, maintained map that sits next to the thing being queried and that the team already knows how to maintain, plus tests with known answers that run in CI [S4, S6, S8]. That is the same shape as the gap ADR 0028 proposal 3 closes for Triage (the session is asked to judge code it cannot see), so the talk is an independent, if weak, vote for context-first. It is also close to what ADR 0013 already does for Review: Warden builds a ranked, cited context pack itself rather than letting the session search.

---

## What the speaker claimed

1. Business intelligence is "dead"; short-lived "artifacts" replace dashboards, and they must give correct answers [S1]. **Marketing framing, not testable.**
2. In the six months before the talk a pattern emerged at Ramp, Stripe (Kai), DoorDash (Vera), OpenAI and Anthropic: the agent reads the same modelled warehouse that serves human analysts, not the source systems [S2, S3]. **Partly supported, partly oversimplified:** see the verification table.
3. Treat the agent as a new consumer of the existing data stack: replicate everything into one database so joins work, model it for the business, and modelling is "an exercise of simplification" [S3].
4. Do not wire an assistant to every system of record over MCP. Reasons given: messy source data, poor query languages (SOQL, JQL, Slack search), no joins across sources [S4]. MCP is kept for actions and single fresh records, and he says the problem is the tools, not the protocol [S4, S5].
5. "You do not just want to connect the agent to the database and then say go look around ... You will not get good answers. We have tried that." Models are better at it than six months ago, but an agent needs "some kind of map" [S6].
6. Skip context-catalog products: "Metadata is a kind of data", so put it in the database. The proposal is an `agents` schema with a `root` table of markdown rows describing the other tables, "AGENTS.md but for databases" [S6].
7. Agents and databases are complementary: agents interpret open questions but "cannot remember literally anything"; databases only remember [S6].
8. Skip the separate vector database; use the warehouse's built-in vector index and plain text columns so one query can mix a semantic predicate with a structured one [S7, S8].
9. The demo agent's system prompt is one line, "go look at agents.root", so schema changes reach the agent without prompt edits [S8].
10. "All agentic systems need evals": questions with known answers, run in CI [S8]. His demo used ten-option multiple choice.
11. The map needs only about three tables (tables, columns, joins), but "the best amount of information ... is still kind of an open question" [S8].
12. Build time: about five hours, two without reviewing the result, three more after "this needs a little architecture" [S8].
13. The approach "works better the smarter the models get, because you're really putting them in charge, rather than ... hamstring[ing] them with some elaborate, over-engineered context assistant" [S10].
14. The data team should own context, use standard components, and "keep your definitions in code, because then the agents can write the code for you" [S10].

---

## Verification against primary sources

| Claim | Primary source | Finding |
|---|---|---|
| Fivetran and dbt Labs merged "earlier this year" (S1) | Fivetran press release, 2026-06-01; Tristan Handy, dbt Labs blog, 2026-06-01 | **Confirmed.** Announced 2025-10-13, completed 2026-06-01; Fraser CEO, Handy president. |
| "Agents schema" is an open standard with a `root` table of markdown (S6) | https://fivetran.com/docs/context-layer/agents-schema; SPEC.md and README in the open-source repo (https://github.com/dbt-labs/agents_schema, MIT, created 2026-04-22; the `fivetran/agents_schema` URL leads to the same repo) | **Confirmed, with more detail than the talk gives.** `AGENTS.ROOT` is `(provider, key, content)` rows, where `content` is free text, written for an agent as the reader; providers add tables such as `AGENTS.DBT_MODEL`, and the repo ships GitHub Actions that publish dbt, Looker, Omni, OSI and Sigma metadata. Fivetran's docs also describe a knowledge graph (concept, entity and edge tables) and a search-index directory, which the talk does not mention. The "world's simplest standard" is the `root` idea; the full spec is larger. The repo's README says it is a discovery layer and "not a replacement for ... source-native metadata APIs"; the standard is about a month older than the talk's "last six months". |
| Ramp built an agentic analyst on dbt and Snowflake (S2) | Ramp engineering, "Building Ramp Research" (https://engineering.ramp.com/post/meet-ramp-research) | **Confirmed and more nuanced.** Context "lives in dbt, Looker, and Snowflake" and was indexed, but the agent also reads domain-owner documentation organised as a file system, and was given tools to inspect column values, branch and backtrack rather than relying only on keyword or vector search. Ramp evaluates its context layer with a test framework in its dbt project that asserts on intermediate steps (tool calls, tables referenced, query shape), not only the final answer. |
| Stripe's Kai connects to Stripe's data platform (S2) | Stripe, "Meet Stripe's Knowledge AI Platform" (https://stripe.dev/blog/meet-stripes-knowledge-ai-platform) | **Oversimplified.** Kai is a general knowledge-work platform (research on accounts, incident triage, compliance prep, warehouse queries) with an Agent Studio where domain teams build skills, run in per-session sandboxes. Querying the warehouse is one use. |
| DoorDash's Vera runs on modelled data (S2) | DoorDash, "Inside Vera, DoorDash's Data Agent", 2026-09-16 (https://careersatdoordash.com/blog/inside-vera-doordashs-data-agent/) | **Confirmed, and the strongest match to the talk's point.** The data model "constrains runtime behavior; access to unmodeled or unverified sources is blocked at the harness level." New context sources start inactive and are promoted only after passing an eval threshold, approved by a domain owner. The pass rate on its own eval set rose from 43% to 90% while the set doubled twice, and DoorDash credits data engineering around the harness more than model gains. All self-reported. That the company is a Fivetran customer was not checked. |
| OpenAI and Anthropic built in-house data agents on the warehouse (S2) | OpenAI, "Inside OpenAI's in-house data agent", 2026-01-29; Anthropic, "How Anthropic enables self-service data analytics with Claude", 2026-06-03 | **Agents confirmed; "same stack only" is not.** OpenAI's agent layers table metadata, human annotations, Codex-derived table definitions, institutional knowledge from Slack, Google Docs and Notion (embedded, with access control), and a learned memory. Anthropic's post says analytics accuracy "is a context and verification problem, not a code generation issue", reports about 95% accuracy on its evals with skills against 21% without, and names canonical datasets and skills as the main levers. Both are self-reported. Fivetran's press release lists OpenAI as a customer; Anthropic as a customer was not found in the sources read. |
| MCP over source systems fails for analytics (S4) | None in the sources read tests this head to head | **Unverified.** The reasons (messy sources, weak query languages, no cross-source joins) are plausible and match the OpenAI and DoorDash designs, but no published comparison was found. Anthropic's own finance team connects its warehouse over MCP and then adds skills, so MCP is not what the posts above avoid; unmapped, uncurated sources are. |
| Built-in vector indexes on "all the major data platforms" work great (S7) | Not checked against each platform's documentation | **Unverified.** |
| Works better the smarter the model gets (S10) | None; no model comparison is shown | **Unverified, and in tension with the rest.** If the model is "in charge" and gets better, why does it still need a map and CI evals? The DoorDash and Anthropic posts say harness and context work, not model choice, drove their gains. |
| Five hours to build (S8) | None | **Self-reported.** Build time says nothing about accuracy; no pass rates were shown. |

---

## Each lesson against Warden

| Lesson | Warden today | Verdict |
|---|---|---|
| Give the agent a map, not a search (5, 6) | Review: Warden builds a ranked, cited, budgeted context pack and the session is tool-less (ADR 0013). Triage: no repository at all on `main` (ADR 0028 context); ADR 0028 proposal 3 would give it read and list tools over a snapshot | Review covered. Triage: **one variant worth measuring** (below) |
| Context lives where the agent already looks, in the team's own artefacts (3, 6, 14) | The repo's own files are the context: `REVIEW.md`, `AGENTS.md`, `CLAUDE.md`, ORDERS and the docs; agent instruction files are human-gate paths (PRD owner decisions); Retro turns maintainer comments into `REVIEW.md` rules as a PR (PRD §5 Retro) | Covered |
| Do not use a pile of tools to gather context (4) | Warden fetches deterministically and the review session is tool-less (ADR 0006, ADR 0013); GitHub effects go through the serialized writer (ADR 0012) | Covered; the talk's MCP argument is not a risk Warden carries |
| Evals with known answers in CI (10) | Replay on a maintainer's past decisions, dev and holdout split, qualification bar (PRD §11, ADR 0018, ADR 0022, ADR 0027) | Covered, and stronger (his are ten-option multiple choice) |
| Test the context layer, including intermediate steps (Ramp, not in the talk) | Replay scores final outputs. A triage session with read and list tools would have intermediate steps (which files it read) that nothing records | **Small gap if proposal 3 ships**: see "Left out" |
| New context starts inactive until it passes an eval (DoorDash, not in the talk) | A new model starts paused (ADR 0022); `REVIEW.md` rules arrive as maintainer-merged PRs (PRD §5 Retro) | Covered by analogy |
| Definitions in code (14) | Rules in one table in code (ADR 0028 proposal 1); YAML business rules (ADR 0010) | Covered |
| The model should be "in charge", not hamstrung (13) | Warden bounds sessions on purpose: fresh, scoped, read-only, no network | **Not taken.** Warden's trust model is the opposite of "put the model in charge" (PRD §11: a model never grades a gate); the talk's claim is about answering questions, where a wrong answer costs a re-ask |

---

## The one variant worth measuring

ADR 0028 proposal 3 gives Triage open read and list tools over the repository snapshot. Fraser's report that an agent left to "go look around" does worse than one handed a map, and the DoorDash and Anthropic posts (self-reported) that curated, mapped context moved their eval numbers, suggest comparing two configurations in the replay Warden already runs:

- **A:** snapshot with read and list tools, as proposed.
- **B:** the same, plus a short orientation block Warden builds itself and puts at the top of the prompt: the repository's top-level layout, the headings of its README, and the paths of `AGENTS.md`, `CLAUDE.md`, `REVIEW.md` and the docs index where they exist. Nothing is generated by the model; it is a map of files the maintainers already wrote.

This costs a few hundred characters of prompt and one more replay run, and it is judged exactly as ADR 0028 already judges everything: full replay before and after, comparison on the cases both configurations scored. It is added to ADR 0028 as a measurement variant, not a decision.

## Left out, with reasons

- **A context catalog or metadata database for Warden.** The talk's whole point is that the map lives in the system being queried. Warden's equivalent is the repository, which already holds its own maps. A separate store would be a second copy of every definition (the problem ADR 0028 proposal 1 removes).
- **Adopting the `AGENTS` schema.** It is for warehouse data. Warden has no warehouse.
- **Recording which files a Triage session read, and asserting on that** (Ramp's intermediate-step tests). Worth doing only if proposal 3 is accepted and replay shows triage misses where the session never opened the file it should have. The `citation` check in proposal 3 already rejects a citation of a path not in the snapshot. Not proposed now.
- **Vector search over past issues and decisions.** Duplicate search stays with Intake (PRD §5 Intake). Fraser's hybrid structured plus semantic query is a good fit for an analytics warehouse; Warden's state is small and exact.
- **"Put the model in charge."** See the table; it conflicts with the bounded-session design on purpose.
- **Any figure from the talk as a target.** There are none, and the "smarter models work better" claim has no data.

## What the talk does not give Warden

- No accuracy numbers, no failure analysis, no comparison against the approaches it argues against. The only demonstration is a driver ranking the speaker himself called "questionable" and had no way to check.
- Nothing on code review, issue triage, or any task where the output is a judgment other people act on. The costs of a wrong answer here (a bad merge, a wrongly closed issue) are not the costs of a wrong dashboard.
- The strongest independent evidence behind it (Anthropic's 21% to 95% with skills, DoorDash's 43% to 90%) is first-party and self-reported, and each bundles several changes at once.

## What could not be checked

- Caption times and a second transcript copy; slide contents.
- Whether DoorDash and Anthropic are Fivetran customers, and whether built-in vector indexes exist and perform as claimed on every major platform.
- Anything about how Fivetran's own production agent performs; the talk gives no numbers and the Fivetran docs read describe the schema, not results.

---

## Would a codebase database help?

**Question (owner, 2026-12-01):** beyond [ADR 0013](../adr/0013-code-lookup.md) code lookup and the ADR 0028 proposal 3 orientation block, would a maintained store that Warden builds and keeps current (symbols, call edges, ownership, change history, decisions, issue-to-code links, past triage and review outcomes) help?
**Researched:** 2026-12-01. **Confidence:** MEDIUM that the store is not worth building now; LOW on every estimate of how much it would help, because no experiment in this repository or in the sources read measures it for triage or review.

> **Status: PROPOSED.** Nothing here changes code. The text changes listed at the end of this section were applied on 2026-12-04 as proposals awaiting owner review (reshaped; see "Validation 2026-12-04").

### Verdict

| Task | Verdict | Why |
|---|---|---|
| Triage, "already fixed / already implemented / intended behaviour" | **Maybe, but not a database.** Measure the snapshot and orientation block first, then a small per-case history block computed from git | The 8 baseline misses of this kind came from a session with no repository at all. The cause is unmeasured fix, not a missing index |
| Review, missed known defect (5 of 14 review misses, plus 1 more with false findings) | **Maybe, as extra items in the ADR 0013 pack, not a store** | The first baseline ran without the ADR 0013 pack ([REPLAY-QUALIFICATION-2026-11-28](REPLAY-QUALIFICATION-2026-11-28.md) §1). **Corrected 2026-12-04:** the pack was run through a model the next day and made the reviewer worse (2 of 14 known defects with it, 6 of 14 without; [REPLAY-AGREEMENT-CAUSES](REPLAY-AGREEMENT-CAUSES-2026-11-28.md#measured-the-context-pack-2026-11-28-evening), ADR 0013, ADR 0029), so the pack is no longer a baseline arm |
| Review, false findings and over-flagging; triage, wrong label with the code in view; format rejections | **No** | These are calibration and schema faults. More facts do not obviously fix them, and extra context can add noise (AGENTS.md study below) |
| Duplicate detection | **No** | Stays with Intake (PRD §5 Intake) |
| Feeding Warden's own past triage and review outcomes back to the model | **No, for now** | A feedback and injection risk with no evidence it helps (below) |
| A persistent graph or semantic index as a product of Warden | **No until an ablation says a specific fact class moves a specific miss class** | Staleness, security and local-footprint costs are certain; the benefit is not measured |

The honest summary is that nobody has measured this question for Warden's two tasks. The one pack run on replay was negative, and the repository-enabled runs since 2026-11-30 are diagnostics on small selected sets, not a controlled comparison ([AGENT-HARNESS-EVALUATION](AGENT-HARNESS-EVALUATION.md)). A third layer cannot be judged before the first two have a number.

### What the talk and its sources actually say

- Fraser's claim is about analytics agents over a warehouse. His map is **three small tables of markdown text** (tables, columns, joins) that the data team keeps, and he calls the right amount of information "an open question" [S6, S8]. It is a hand-written description of a thing, not a derived index of it. He reports no accuracy numbers [see "What the talk does not give Warden" above].
- The [Agents Schema repository](https://github.com/dbt-labs/agents_schema) (read 2026-12-01; the README states the standard is a discovery layer, not a replacement for source-native metadata) lists "whether a source is stale" among the questions its metadata can answer, defines no freshness mechanism on the page read, and publishes no evaluation or accuracy figures. The SPEC.md itself was not read in this pass. The repository showed about 74 stars and a `v0.0.11` tag: an early standard, with no measured effect.
- DoorDash and Anthropic report large eval gains (43% to 90%; 21% to 95% with skills) from curated, owner-approved context. Both are first-party, bundle several changes, and are about answering questions over data, where the context is the semantic definitions of metrics. The nearest code analogue is "what does this project's own documentation say", which Warden already feeds in (REVIEW.md, AGENTS.md; Fraser lesson 2 above). They do not show that a derived call graph helps a model judge an issue or a diff.
- Both Ramp and DoorDash also gate the context itself behind evals. The transferable lesson is the process (new context starts inactive, replay decides), not the store.

### What code-intelligence work has measured

| Source | What it measured | What it supports for Warden |
|---|---|---|
| [Gloaguen et al., "Evaluating AGENTS.md" (arXiv 2602.11988)](https://arxiv.org/abs/2602.11988), read at abstract level only | Repo-level context files, LLM-generated and developer-written, for coding agents on SWE-bench Lite and a new issue benchmark, several agent and model pairs | Context files do **not generally improve success** and raise inference cost by **over 20%** on average. The strongest direct evidence against "more context is free". It tests prose files on patch-writing tasks, not graph lookups or triage or review. Per-type numbers not read |
| [LocAgent (arXiv 2503.09089)](https://arxiv.org/abs/2503.09089), abstract only | A graph of files, classes and functions (imports, calls, inheritance) used by an agent to localise the code an issue needs changed | Up to 92.7% file-level accuracy and 12% better downstream issue resolution at Pass@10, and about 86% lower cost with a fine-tuned 32B model, as reported. Baselines and benchmark details not read. **Supports a graph for locating code from an issue**, which is the first step of triage and a possible help for "does the code already do this". Not the same as judging whether it should be changed |
| RepoGraph, ICLR 2025 (as summarised by a search result; paper tables not read) | A line-level repository graph plugged into four SWE-bench frameworks | Agentless with Claude 3.5 Sonnet 27.67% to 30.33% on SWE-bench Lite, about 2.7 points. A modest, plausible effect on patch writing |
| GSD Atlas evaluation, already in [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) §2 | 450 sessions, a graph tool against a grep baseline, under Claude Code | Accuracy 0.80 against 0.75, but 60% more tokens, the citation criterion not met, and the graph tools called in only 86 of 225 sessions. A graph did not clearly beat grep once tool overhead and non-use were counted |
| CodeGraph project page (a tree-sitter, SQLite, local, MIT tool this repository's own tooling uses; read 2026-12-01) | The project's own re-measurement on seven open-source repositories with Claude Opus 4.8, four runs per arm | Reports 62% fewer tokens and 44% cheaper, with smaller savings on Django and Gin. This measures **exploration cost** on questions about code, self-reported, and says nothing about whether answers became more correct. The page also says some synthesized callback and event edges in large repositories can lag the code and that output does not flag it |
| SCIP ([scip-code.org](https://scip-code.org/)) | A protocol for code-navigation indexes, with indexers for about a dozen language families | A format, not an experiment. The page read gives no revision-binding rule and no agent measurements; [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) §3 already notes a batch index must be tied to the exact source revision by the consumer |

Not verified in this pass: Memtrace's vendor, license and any benchmark (the documentation site could not be reached, and CODE-INTELLIGENCE-OPTIONS §6 already warns its identity is not established); Sourcegraph's own measurements; tree-sitter's accuracy for call edges (the options note says tree-sitter relationships "must not be presented as compiler-exact"); any study of a code graph for **issue triage** or **review comment accuracy** specifically. The last gap matters most: the published numbers are about localisation and patch generation, not Warden's tasks.

Reading across the table: structural context reliably cuts **how much a session has to read**, plausibly helps **locating** code, and has mixed to weak evidence on **correctness**. Warden's failures are mostly correctness and calibration. That is why the answer is "maybe, test it" and not "yes".

### Costs that are certain

- **Staleness.** A store is a second copy of facts the repository already holds. ADR 0013 avoids the problem by building the pack per pull request from a read-only snapshot and checking each cited item against `git show <head>:<path>`. A persistent store needs a freshness rule per fact (what commit, what branch, what base versus head for review). A stale "no references" answer is worse than none; CODE-INTELLIGENCE-OPTIONS §4 already says missing evidence must never read as "no references". The rule that survives: key every fact to a commit sha, rebuild or reconcile on mismatch, and drop on doubt. Tools differ here (CodeGraph reconciles on connect and watches files; Atlas uses a writer lease), and none of those were exercised on this repository.
- **Security.** Review context comes from untrusted contributors. ADR 0013's containment (`git archive` snapshot, no repository plugins, symlinks refused) exists because indexers run over untrusted code, and the ADR 0004 proof record shows a repository-supplied `opencode.json` could redirect a provider. A store that **persists text derived from issues, comments and diffs** and is read by a later session is a stored prompt-injection channel: one hostile issue body becomes context for every later run. That channel does not exist today because each session is fresh (ADR 0004). Any store would need provenance per row, no model-written rows, and a trust label so an author-controlled string is never served as a maintainer decision.
- **Local-first and footprint.** ADR 0004 and 0007 bound everything by local memory and context. A graph adds an index build (ADR 0013's pack took 0.2 to 6 seconds per PR on the pilot; a full-repository graph build was not measured), a database file, a daemon or watcher, and a dependency on a language grammar per repository. Warden is releasable and configurable per repository (ADR 0005); each adopting repository would carry that cost. The model pool's context window is also the real limit: the pack budget is 16,000 characters, and extra facts compete with the diff for it.
- **Over-fitting.** A store designed from the 64 cases and then judged on them proves nothing; ADR 0018 and 0027 already require a dev and holdout split. The baseline set is the tuning set.

### How Warden's own data could feed one, and why not yet

Warden already keeps what a store would need to be built from: the ledger and state writer (ADR 0012), verdict and replay records, maintainer overrides, merged and reverted factory PRs. Two uses are worth naming and two are not.

- **Worth testing, computed at query time and never stored as truth:** (a) for a review, the last commits and authors that touched the changed lines, and the files that changed together with them (git history only); (b) for a triage, past issues and PRs that cite the same paths, with the **maintainer's** outcome. Both are cheap `git log` and ledger lookups, built per case, as of the case's base commit.
- **Not now: feeding Warden's own model-produced labels back.** A past triage label is the model's guess unless a maintainer confirmed it; training the next run on its own output entrenches errors, which PRD §11 avoids by never letting a model grade a gate. Only maintainer-confirmed outcomes count, and the set of those is small (the 64-case set is all of it).
- **Not now: decisions and rationale extraction** (the "decision memory" some tools offer). Warden's decisions already live in ADRs, `REVIEW.md` and the PRD, which a snapshot can read directly. Extracting them into a graph creates the second copy that ADR 0028 proposal 1 removes for rules.
- **Replay leakage.** Any history block for a replay case must be cut at that case's date, or the "future" fix commit gives the model the answer. This is the easiest way to make a database look good for the wrong reason.

### Smallest experiment (ADR 0018 replay)

Run on the **dev half** only, same model, harness version and settings, scored on the cases every arm scored (ADR 0018, 2026-11-28), with the repair round in place. The three arms the owner has already approved or proposed come first, because a database is only worth building if they leave a gap.

| Arm | Triage | Review |
|---|---|---|
| A. Baseline | no repository (as on the first baseline; **since 2026-11-30 define A as the configuration on `main` at the time of the run**) | patch only (same caveat: Review now gets whole changed files and the head checkout) |
| B. Planned context | ADR 0028 proposal 3 snapshot and tools, and the orientation variant | the ADR 0013 pack (`--context-pack`), **which measured worse than none on 2026-11-28 and is dropped from B in the ADR 0028 ladder** |
| C. B plus history facts | B, plus per-case cited-path history and maintainer-confirmed prior outcomes, as of the base commit | B, plus last-touch commits and co-change files for changed hunks |
| O. Oracle (diagnostic) | hand-written best possible context for the cases A got wrong | same |

1. **Run A against B first.** This uses code that exists or is already proposed. No new store.
2. **Run O on the failing cases.** If a hand-written perfect context does not fix a miss class, no database will, and that class is closed. This is the cheap upper bound, and it should be run before building anything.
3. **Run C only for the miss classes where B left a gap and O showed context can close it.** C is built from git and the ledger per case, with no persistent index, so the experiment costs a script, not an architecture.
4. Record per ADR 0018: agreement counts with denominators, session time, tokens, and (new) what each context item cost against the 16,000-character budget.

**Read as:** a fact class (symbols and callers, history, prior outcomes) is kept only if it moves a named miss class by more than noise, judged with ADR 0022's definitions: improved when the whole 95% interval of the paired difference is above zero, and degraded unless the interval rules out a drop of more than 5 points (this note first paraphrased the second half wrongly).

**What would falsify "a database helps":**
- O does not improve the miss class (context is not the limit).
- B closes the gap, so C adds nothing beyond its interval (the planned context is enough).
- C improves the dev half but not the holdout (over-fitting), or helps only in a replay with leakage that a date cut removes.
- Token or time cost rises more than the gain justifies, the AGENTS.md pattern (no gain, more than 20% cost).
- Context raises false findings in review: more facts give a small model more things to cite wrongly.
- C's gain is entirely from items a per-case git query already supplies, which would show a store is unnecessary even where context helps.

If C wins, the next step is still not a database: it is making that per-case query a named step in the context pack. Only if the same facts must be served across many sessions faster than they can be rebuilt would a persistent index be justified, and that is a separate, measured decision under CODE-INTELLIGENCE-OPTIONS §5 (its own provider evaluation is still open).

### Proposed changes (not applied)

- **ADR 0028, Measurement:** extend the proposal 3 variant from two arms to the A, B, C, O ladder above, with the oracle arm and the date-cut rule for history. State that no persistent store is proposed.
- **ADR 0013, Consequences** (applied to ADR 0029 instead, see below): a line that history and co-change items are candidates for the pack only after arm C shows a gain, and that any persisted context must be keyed to a commit sha and carry provenance.
- **PRD §11:** add the leakage rule to the replay set description: any context built for a replay case is limited to what existed at the case's base commit.
- **CODE-INTELLIGENCE-OPTIONS §5:** note that the 65-case lookup protocol measures lookup correctness, not triage or review outcomes, so it cannot by itself justify a graph for Warden's tasks.

### What could not be checked

- Agents Schema SPEC.md; the full texts of LocAgent, RepoGraph and AGENTS.md papers (abstract or search-summary level only); the CodeGraph benchmark method beyond the project page.
- Memtrace, Sourcegraph and tree-sitter claims; any study of graph context for issue triage or review accuracy.
- Whether the owner's local model can use more structured context at all: nothing here is measured on the pool's model, and the baseline's format rejections show it already struggles with structure.

## Validation 2026-12-04

Checked against the ADRs, the PRD and the replay notes on `main`; changes are proposals awaiting owner review.

- **Applied, reshaped:** the A/B/C/O ladder is in [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) and says no persistent store is proposed. Reshaped because two premises had gone stale: the ADR 0013 pack was run on 2026-11-29 and was worse than none, and Triage has had a repository-enabled mode since 2026-11-30. Arm A is now "the configuration on `main` when the run starts", the pack is out of every arm, and arm B is Triage-only.
- **Applied:** the history and co-change rule and the commit-sha-and-provenance rule for any persisted context went to [ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md) (Consequences), not ADR 0013: ADR 0029 is the lookup ADR that owns the revision-binding rule, and ADR 0013 is the pack it must beat.
- **Applied:** PRD §11 **[D]**: context built for a replay case is limited to what existed at the case's base commit.
- **Applied:** the scope note in [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) §5 (the 65 cases measure lookup, not triage or review outcomes).
- **Corrected in this note:** the claim that the pack "has never been run through a model", and the paraphrase of ADR 0022's degradation rule.
