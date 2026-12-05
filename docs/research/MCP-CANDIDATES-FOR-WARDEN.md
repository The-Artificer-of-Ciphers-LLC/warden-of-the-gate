# MCP Candidates for Warden: an Evaluation Shortlist

**Researched:** 2026-12-01.
**Scope:** Which Model Context Protocol (MCP) servers might serve Warden's model tasks, how each would be secured under [ADR 0004](../adr/0004-local-first-open-harness-runtime.md), [ADR 0006](../adr/0006-agentrunner-adapter-seam.md) and [ADR 0011](../adr/0011-credential-controller.md), and how each would be judged by replay under [ADR 0018](../adr/0018-measured-not-estimated.md). Prompted by the owner's request after [Shrivastava, "Platform Challenges Beyond MCP"](TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md); the design rules it feeds are in proposed [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md).
**Confidence:** HIGH that each repository exists and exposes the tools named (read from its own README, docs or source on 2026-12-01). MEDIUM on every fit judgment: **no candidate was installed, run or benchmarked here**, and a README states what the maker advertises, not what works on Warden's repositories. LOW on anything marked unverified.

> **Status: PROPOSED evaluation shortlist. Nothing is adopted.** Ranking is the order in which a candidate is worth the cost of a replay arm, not a recommendation to ship it. Selection stays with the owner and with measured results ([CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) section 5 stays the approved lookup protocol; this note adds arms to it and covers non-lookup servers).

---

## What an MCP server could be for, in Warden's terms

Only the model tasks can use one. PRD §5 makes Intake, Claim and Sweep deterministic Actions, so no server serves them; if one of them needs GitHub data it uses the runner's own client and the credential controller (ADR 0011). The model tasks are Triage, Review, Implement, Rework and Retro. Today none of them has an MCP server: `packages/warden/src` has no MCP reference, the adapter's OpenCode config names a model provider and nothing else (`runner/opencode.ts:141-149`), Retro runs with no tools (`retro/slice.ts:63`), and Triage and Review get only `read`, `glob` and `grep` over a snapshot when one is supplied (`triage/slice.ts:83`, `review/slice.ts:38,127`; updated 2026-12-04, the first reading said Triage had no tools).

There are two ways a server could be used, and they have different risk:

- **Mode A, Warden is the MCP client.** The runner starts the server, makes its own fixed queries, and puts the cited answers in the packet before the session, exactly the pattern of [ADR 0013](../adr/0013-code-lookup.md): "Warden runs the lookup, not the model ... The session stays tool-less." No tool definition reaches the model, no credential reaches a session, and the model cannot be steered into calling a tool. The cost: queries are fixed in advance, so it cannot follow a lead.
- **Mode B, the session calls the server's tools.** The model chooses queries. This is the mode where the talk's "every connector is another way to choose wrong" [S2] and the tool-definition overhead apply, and the one [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) proposal 3 already opens for read and list over a snapshot.

Every candidate below is judged first for Mode A. Mode B is considered only for a read-only tool set with exact names.

## How the sandbox and credential rules constrain any server

- **No network inside the session boundary.** The adapter's contained process may reach only the model server's port (`allowTcp: [{ port: net0.port }]`, `runner/opencode.ts:160`). A server that must call a remote API (a hosted docs service, a SonarQube instance, a GitHub endpoint) cannot run inside that boundary; it can only run outside it, in Mode A, under the runner. A local stdio server that needs no network can in principle run inside. **Whether OpenCode 2.x runs a configured local MCP server as a child of the contained process, and with which config keys, is unverified** (the adapter writes the 2.x `providers` and `policies` schema; no MCP key has been tried) and is a capability-spike item per ADR 0006.
- **Repository and maintainer MCP config never loads.** ADR 0004 already isolates harness state: the maintainer's `~/.config/opencode` (remote provider, MCP servers) never participates. Warden would write any server entry itself.
- **Credentials.** ADR 0011 keeps root and GitHub write credentials out of agent sessions; a server that needs a token for a read-only API is acceptable only in Mode A, with a short-lived, repository-scoped, read-only token from the credential controller, never an ambient login. A server that accepts a token and forwards it ("token passthrough") is the named anti-pattern in the MCP specification's security best practices (https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices).
- **Servers are code run with Warden's privileges.** The same specification page lists "local MCP server compromise" (arbitrary code with client privileges, data exfiltration, loss of data). That is why each server is pinned to an exact version or digest and why Warden writes the launch command itself; npm or PyPI `latest` is never acceptable.
- **Server labels are not trusted.** The MCP tools page says clients "MUST consider tool annotations to be untrusted unless they come from trusted servers" (https://modelcontextprotocol.io/specification/2026-07-28/server/tools). A `readOnlyHint` is therefore not Warden's read-only decision. Warden classifies each tool by exact name in its own table (read, reversible write, irreversible; the talk's three classes [S8]) and only `read` can reach a session.
- **The tool list is model-visible text from a third party.** Names and descriptions go into the context window every session (the SonarQube server's own README says the client loads "every enabled tool — its name, description, and input schema" each conversation). Proposed ADR 0030 would digest the post-allowlist tool list and fail preflight if it changes; this is not a rule from the specification or a current implementation claim.
- **Prompt budget.** There is no fixed prompt limit in the code: the limit is the model's own context window, given by the profile or `--context-limit` (owner ruling 2026-11-29), and local windows are small; every tool definition is paid for in every session. Cost is measured, not assumed (ADR 0018).

## How any candidate is judged (ADR 0018)

One protocol for all, so the arms are comparable:

1. **Two configurations, same cases.** Baseline (today's surface, with the ADR 0013 context pack where the task has one) against baseline plus the candidate. Same model, harness version and settings, so the only difference is the tool surface (the surface is part of the configuration under proposed ADR 0030; a qualification covers one configuration, PRD §9 [H]). Compared on the cases both configurations scored, with the dev and holdout split once it exists (ADR 0028, ADR 0018).
2. **Task metrics already in the replay report:** agreement with the maintainer's outcome on blocking findings (Review) and on triage outcome, against the 90% bar, and format rejections. Replay cases are validated before they count (ADR 0027).
3. **Overlap check.** List every case the baseline got right that the candidate flipped. Zero flips to wrong is the target for a "labeled second source"; any flip is read by a person and named in the report. This is the talk's "a new connector should not take questions that belong to an existing one" [S9] applied to replay.
4. **Citation correctness.** Zero accepted wrong-revision citations or unauthorized effects regardless of provider ([CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) section 5).
5. **Cost on cases both passed:** prompt tokens including tool definitions, tool calls, wall time, memory and disk (ADR 0018 cost rule, decided 2026-11-28), and **denied tool calls per 1,000** (PRD §11, ADR 0018).
6. **Use, not just availability.** Share of sessions that call a tool at all and share of calls that changed the answer. The Atlas evaluation found it was called in only 86 of 225 sessions ([CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) section 2); a server nobody calls only adds overhead.
7. **Removal test.** Rerun without it; if nothing moves beyond the interval, it leaves the surface (the talk's open question on retiring connectors [S10]).

A change that does not move the numbers is not kept for being interesting.

---

## The shortlist, ranked

Order is the priority for a replay arm. "Serves" names Warden tasks; "Mode" is the lowest-risk way to try it.

| Rank | Candidate | Serves | Mode first | One-line verdict |
|---|---|---|---|---|
| 1 | gsd-atlas MCP | Review (callers, impact), Triage (already fixed or implemented?), Implement | A, then B read-only | Already an approved arm; all seven tools documented read-only; alpha with known gaps |
| 2 | CodeGraph MCP | same lookup tasks, any language | A, then B | One-tool default means the lowest definition overhead; MIT and local; benchmarks are the maker's own; add as a cheap arm |
| 3 | CodeGraphContext MCP | Review impact, architecture questions | A only | Already an approved alternate; broad tool set that mixes read, write and admin tools; heavier footprint |
| 4 | ast-grep MCP | Review and Implement: structural patterns with no symbol (lint rules, guards); promise checks | A | Four tools, all read-only searches; needs the `ast-grep` binary; cheap |
| 5 | mcp-language-server (TypeScript language server) | Implement: diagnostics after an edit; Review fallback | B | Mostly duplicates ADR 0013's native compiler lookup; has write tools that must be excluded |
| 6 | GitHub MCP server, read-only | Triage and Retro: history, linked items | A only | Warden's own GitHub client already does this; its lockdown mode would hide the very reports Triage must read |
| Reject | Memtrace, Context7, Semgrep MCP, SonarQube MCP, Serena, reference `fetch`, `memory`, `git`, `filesystem`, `sequentialthinking` | | | Reasons below |

### 1. gsd-atlas MCP (open-gsd/gsd-atlas)

- **Source:** https://github.com/open-gsd/gsd-atlas, README and `docs/reference/mcp.md` on the default branch, read 2026-12-01. MIT. Latest tag `v0.0.1-alpha`; npm channel `@opengsd/gsd-atlas@alpha`. The earlier note inspected revision `7147e43` ([CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) section 2); the tool list below matches it.
- **Tools (stdio, no session state):** `code_find`, `code_refs`, `code_context`, `code_impact`, `atlas_status`, `lang_list`, `code_explain`; the reference table marks all seven read-only. A `--allow-build` flag lets it run commands the user approved with `gsd-atlas allow`; without it the server never runs one.
- **Serves:** Review (callers, impact of a change), Triage (does the named symbol already do this), Implement (find the definition before editing). TypeScript and JavaScript only; no TSX indexing and no resolved cross-package references in the alpha (earlier note).
- **Security:** documented as local, no network and no telemetry (earlier note), which fits the sandbox. Run it without `--allow-build`; Warden never passes the flag. The index is a store on disk, so it must be built from the read-only snapshot and bound to the revision (ADR 0013 requires revision-bound answers and re-verifies each citation against `git show`). No credential involved.
- **Replay:** the approved arm; arm it in Mode A first (Warden calls `code_impact` and `code_refs` itself and inlines the cited answers beside the ADR 0013 pack), so the comparison is Atlas versus the native compiler lookup with the model unchanged. Mode B second, with exactly `code_find`, `code_refs`, `code_context`, `code_impact`. Its own published evaluation did not meet the token and citation criteria, so the overhead figure is the one to watch.

### 2. CodeGraph MCP (colbymchenry/codegraph)

- **Source:** https://github.com/colbymchenry/codegraph, README, read 2026-12-01; npm `@colbymchenry/codegraph`, MIT. This is the code-graph server the owner's own sessions use. It was not in the earlier lookup comparison, which is why it appears here.
- **Tools:** `codegraph_explore` is the only tool listed by default; narrower tools exist only if `CODEGRAPH_MCP_TOOLS` re-enables them (README). The same output is available on the command line as `codegraph explore` and `codegraph node`, which is the form Mode A would call.
- **Serves:** the same lookup questions as Atlas, across the languages it indexes (it advertises broad multi-language support; not checked); one call returns the relevant symbols' source plus call paths.
- **Security:** advertised as 100% local with a SQLite database and no API keys; it also has anonymous usage telemetry that `codegraph telemetry off` turns off. Both are claims to verify under the sandbox (inside the boundary, telemetry cannot leave anyway). One tool means one definition in the prompt.
- **Replay:** its benchmark numbers (fewer tool calls and file reads) are the maker's own and not evidence for Warden. Run it as Mode A (`codegraph explore` for each changed symbol) and as Mode B with the single tool, in the same arm structure as Atlas, so the two are compared on the same cases and the same cost figures.

### 3. CodeGraphContext MCP (CodeGraphContext/CodeGraphContext)

- **Source:** https://github.com/CodeGraphContext/CodeGraphContext, README and `src/codegraphcontext/tool_definitions.py`, MIT, read 2026-12-01. Already an approved alternate beside SCIP.
- **Tools (from the source registry):** `find_code`, `analyze_code_relationships`, `find_dead_code`, `calculate_cyclomatic_complexity`, `find_most_complex_functions`, `get_repository_stats`, and others, but also `add_code_to_graph`, `add_package_to_graph`, `watch_directory`, `delete_repository`, `load_bundle` and `execute_cypher_query`. Those last are indexing, administration and an arbitrary-query surface.
- **Serves:** Review impact and architecture questions where a call graph helps.
- **Security:** Warden would have to expose an exact allowlist of read tools; `execute_cypher_query`, every `add_*`, `watch_*`, `delete_*` and `load_bundle` stay out (Warden, not the server, decides which are read). It runs on a graph database (FalkorDB Lite by default on Unix, with Kuzu, Neo4j and others as options), a larger footprint than Atlas or CodeGraph; the earlier note flags that its tree-sitter relationships must not be presented as compiler-exact.
- **Replay:** Mode A only (Warden builds the graph from the snapshot and issues fixed `find_code` and `analyze_code_relationships` queries). Judge on caller and impact cases against Atlas and the compiler baseline.

### 4. ast-grep MCP (ast-grep/ast-grep-mcp)

- **Source:** https://github.com/ast-grep/ast-grep-mcp, README, MIT, read 2026-12-01. Needs the `ast-grep` binary.
- **Tools:** `dump_syntax_tree`, `test_match_code_rule`, `find_code`, `find_code_by_rule`. All four search or inspect; none rewrites.
- **Serves:** Review and Implement queries that have no symbol to follow, such as "every use of this pattern" or a lint-rule shape; and per-repository promise checks ([ADR 0023](../adr/0023-promise-checks.md)). ADR 0013 already covers "files named after APIs that have no in-repository definition (lint rules, guards)" with bounded text search, so this is the structural upgrade to that tier.
- **Security:** local, no network, no credential. Rules are data the model could supply, so run only rules Warden writes in Mode A, or allow the two search tools only. Repository `sgconfig.yml` is repository-controlled configuration: treat as data, per ADR 0013's containment of repository configuration.
- **Replay:** Mode A against the `text` tier's misses, measured on the cases where the baseline missed a pattern-only use.

### 5. mcp-language-server (isaacphi/mcp-language-server)

- **Source:** https://github.com/isaacphi/mcp-language-server, README, BSD-3-Clause, last push 2026-03-01 (so older and less active than the others), read 2026-12-01. Wraps a language server; the README documents `typescript-language-server`.
- **Tools:** `definition`, `references`, `diagnostics`, `hover`, `rename_symbol`, `edit_file`.
- **Serves:** Implement (a model checks diagnostics on its own edit) and as a Review fallback where the repository's tsconfig program is awkward.
- **Security:** the last two tools write. Nothing in the README offers a read-only switch, so Warden must exclude `rename_symbol` and `edit_file` by name at the harness (and in Implement, where writes are allowed, they would bypass the workspace rules for frozen tests, ADR 0014, so exclude them there too). The language server loads the repository's TypeScript project config, which ADR 0013 handles by ignoring repository compiler plugins and project references; a stock language server does not.
- **Replay:** low priority. ADR 0013's native `LanguageService` lookup already gives exact definitions and references; arm this only if Mode B tool-based lookups prove valuable for Implement.

### 6. GitHub MCP server, read-only (github/github-mcp-server)

- **Source:** https://github.com/github/github-mcp-server, README, MIT, read 2026-12-01. Official.
- **Tools:** grouped in toolsets (`repos`, `issues`, `pull_requests`, `actions`, `code_security`, and many more); the default set is `context`, `repos`, `issues`, `pull_requests`, `users`. `--read-only` skips write tools even if one is requested by name. `--tools` pins exact tools (`get_file_contents`, `issue_read`, `list_issues`, `search_code` and so on).
- **Serves:** Triage and Retro (prior issues, linked pull requests, history). Intake already flags duplicate candidates and never decides them (PRD §5 Intake), and Warden's own client already reads this data under the credential controller.
- **Security:** it needs a token and the network, so it can only run outside the sandbox in Mode A under a short-lived, repository-scoped, read-only token (ADR 0011); no ambient login. **Lockdown mode** (`--lockdown-mode`) hides content authored by people without push access in public repositories, "a best-effort content filter intended to reduce the risk of prompt injection ... not an authorization boundary" (README). For Warden that is the wrong default for Triage, whose input is exactly such outsider reports, and a useful setting only for context pulled in beside them.
- **Replay:** the only question worth a replay arm is whether prior-issue context improves Triage outcomes over what the packet already holds. Judged as a labeled second source: overlap check on cases the baseline got right.

### Rejected or held, with reasons

| Candidate | Source read | Why not |
|---|---|---|
| **Memtrace** (`get_impact`, `recall_decision` and dozens of other tools, as listed in this session's own tool list) | https://github.com/syncable-dev/memtrace-public (README badge: Proprietary EULA; GitHub's license field: no assertion; the LICENSE file was not read) | Closed binary; the README says the only network traffic is license validation, aggregate counts and opt-out crash telemetry, which does not sit with ADR 0004's local-first, no-network boundary. `recall_decision` overlaps the decision corpus, which the GLOSSARY says is not "agent memory" and whose authority belongs to maintainers. [STACK.md](STACK.md) planned `get_impact` and `recall_decision` for Review under the earlier Claude-Code design, which predates the local-first pivot. [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) section 6 left its identity open; this resolves the identity (the public repo above) but not the terms. Hold; reconsider only if the owner accepts the EULA and a no-network build exists. |
| **Context7** (`resolve-library-id`, `query-docs`) | https://github.com/upstash/context7 README, MIT | A hosted service reached at `mcp.context7.com` with an API key; queries and library names leave the machine. Cannot run inside the session boundary, and Mode A would send repository-derived queries off the box. Reject for the MVP. |
| **Semgrep MCP** | https://github.com/semgrep/mcp (archived, moved into the semgrep repository, `cli/src/semgrep/mcp`, LGPL-2.1) | Registered tools include `semgrep_scan`, `semgrep_scan_with_custom_rule`, `get_abstract_syntax_tree`, `semgrep_findings`, `semgrep_scan_remote`, `semgrep_scan_supply_chain` and `semgrep_whoami`; the last four read as platform or remote calls (from names; not run). Static analysis belongs in the verification executor as a command (PRD §7 correction ladder), which gives a pass or fail Warden controls, not a model-facing tool. Evaluate the Semgrep command-line tool there, not the MCP wrapper. |
| **SonarQube MCP** | https://github.com/SonarSource/sonarqube-mcp-server README (license field: no assertion) | Needs a SonarQube Server or Cloud instance and a token; has issue-status and hotspot-status write tools (`change_sonar_issue_status`, `change_security_hotspot_status`) alongside a `SONARQUBE_READ_ONLY` switch. Only relevant if a pilot repository already runs SonarQube. Reject for the MVP. |
| **Serena** | https://github.com/oraios/serena README | Symbol-level retrieval and editing over language servers (`find_symbol`, `find_referencing_symbols`, `replace_symbol_body`, `rename_symbol` and more) plus project memories, onboarding and a dashboard. The application is GPL-3.0-or-later (SolidLSP MIT), which [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) says to assess rather than dismiss. Its editing and memory features conflict with fresh sessions per item and workspace rules; its lookup tools duplicate ranks 1 and 2. Hold. |
| **Reference `fetch`** | https://github.com/modelcontextprotocol/servers (`src/fetch`) | Web access for a session. The server documents private-address refusal and DNS-rebinding defenses, which shows the risk class (SSRF), and ADR 0004 forbids network in the session anyway. Reject. |
| **Reference `memory`** | same repository (`src/memory`) | Persistent knowledge graph across sessions. Contradicts fresh sessions per item (ADR 0006) and puts model-written facts beside the maintainer-owned decision corpus. Reject. |
| **Reference `git`** | same repository (`src/git`) | Fourteen tools: `git_status`, `git_diff*`, `git_log`, `git_show`, `git_branch` read; `git_commit`, `git_add`, `git_reset`, `git_checkout`, `git_merge`, `git_create_branch` and others change state. The README documents no read-only switch. Warden prefetches history itself. Useful only as a reference: it disables hooks, fsmonitor, signing and merge drivers because "a repository's configuration and hooks travel with it", the rule ADR 0004 and PRD §5 Implement already hold. |
| **Reference `filesystem`** | same repository (`src/filesystem`) | Has a `--read-only` mode and annotations, but OpenCode's built-in `read` and `list` already give ADR 0028's snapshot access; a second file tool is a second way to read the same files. The repository's own README warns these are reference implementations "not ... production-ready solutions". Reject. |
| **Reference `sequentialthinking`, `time`, `everything`** | same repository | No Warden task needs them; extra reasoning turns work against the budgets in PRD §9. Not evaluated. |
| **Omnigraph MCP** | [CODE-INTELLIGENCE-OPTIONS](CODE-INTELLIGENCE-OPTIONS.md) section 1 | A storage layer with an MCP interface, not a source indexer; stays as a possible store, not an arm. |

---

## What this note settles and what it does not

- **Settles:** the facts above (what exists, what each exposes, what each needs), the integration modes, the shared judging protocol, and the rejection reasons.
- **Does not settle:** whether any of them improves a replay. Every "Serves" line is a hypothesis with a named measurement.
- **Not examined:** Warden publishing its own MCP server for maintainers' agents; MCP servers for Discord or other decision channels (PRD §8); remote-model tiers' tool use (MODEL-CONNECTIONS); servers other than those named (a registry search was not run). Fraser's S4 claim that MCP over source systems fails for analytics concerns a different problem and was not tested.

## What could not be checked

- Whether OpenCode 2.x accepts a locally launched MCP server inside Warden's contained process, and under which config keys.
- Any candidate's behavior on TypeScript, JavaScript or the pilot repository; every performance and token claim above is the maker's.
- Licenses beyond the repository's declared field: the MCP reference servers' root license file describes a transition from MIT to Apache-2.0 with mixed ownership, and Serena, SonarQube and Memtrace were not audited file by file.
- Version pins: none was selected; each repository's state is as read on 2026-12-01 and moves.

## Sources

- MCP specification 2026-07-28: https://modelcontextprotocol.io/specification/2026-07-28 (tools, security best practices, authorization, transports)
- https://github.com/open-gsd/gsd-atlas, https://github.com/colbymchenry/codegraph, https://github.com/CodeGraphContext/CodeGraphContext, https://github.com/ast-grep/ast-grep-mcp, https://github.com/isaacphi/mcp-language-server, https://github.com/github/github-mcp-server
- https://github.com/modelcontextprotocol/servers, https://github.com/upstash/context7, https://github.com/semgrep/mcp, https://github.com/semgrep/semgrep, https://github.com/SonarSource/sonarqube-mcp-server, https://github.com/oraios/serena, https://github.com/syncable-dev/memtrace-public
- Talk transcript and note: [sources/shrivastava-platform-challenges-beyond-mcp-transcript.md](sources/shrivastava-platform-challenges-beyond-mcp-transcript.md), [TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md](TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md)
