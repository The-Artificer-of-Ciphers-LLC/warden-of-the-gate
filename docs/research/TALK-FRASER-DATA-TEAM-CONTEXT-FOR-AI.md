# Talk Research: "The New Job of the Data Team Is Providing Context to AI" — George Fraser, Fivetran

**Source:** AI Engineer Code Summit 2026 (San Francisco), Day 1, Tuesday 10 November 2026, 2:20 to 2:45 pm (https://aiewf.app/sessions/s0020). Posted on the AI Engineer YouTube channel on 2026-12-01, length 27:21.
- Video: https://www.youtube.com/watch?v=sMkeP2FQWbc
- Transcript: [sources/fraser-data-team-context-for-ai-transcript.md](sources/fraser-data-team-context-for-ai-transcript.md). No caption times could be read, so this note cites its segment labels **[S1]** to **[S10]**, which follow the chapter list in the video description.

**Speaker:** George Fraser, CEO and co-founder of Fivetran, CEO of Fivetran + dbt Labs since the merger closed on 1 June 2026 (Fivetran press release, 2026-06-01). He sells the ingestion and modelling layers the talk recommends, so every "you do not need to buy X" in it is also a pitch for his own product line.
**Researched:** 2026-12-01.
**Confidence:** HIGH for what the talk claims (full transcript read; captions are auto-generated, one copy only). MEDIUM for how the lessons carry to Warden: the talk is about analytics agents answering questions over a data warehouse, not about code review or issue triage, and its evidence is one five-hour demo plus other companies' blog posts. It reports no accuracy numbers of its own.

> **Status: PROPOSED.** Nothing here changes code. One measurement variant is added to [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) (marked there); no PRD text changes.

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
