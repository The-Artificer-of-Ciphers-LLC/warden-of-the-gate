# Schmid, "I deleted 90% of my harness (And It Got Better)" (AI Engineer, Google DeepMind)

**Domain:** What a coding-agent harness should give a model: one Bash tool against many structured tools, short system prompts, and measuring tokens and turns instead of only accuracy.
**Researched:** 2026-12-08, against `main` at `6288cf3`. Sources: the YouTube page for `AnUH-wLTizU` (title, channel line, description, chapter list), a copy of the video's auto-generated captions read through Exa's page reader on the video URL, the speaker's own posts (Code Mode, Agent Harnesses, "superhuman in Bash", "use MCP servers"), the Vercel post he cites, and the MCP tools specification (draft).
**Confidence:** HIGH that the talk and the posts say what is recorded here. LOW as evidence for Warden: every number is the speaker's own, on Google models he names (the captions garble the names, see below), and none of his data or harness is public.

> **Transcript quality.** The captions are speech-recognition output with no times, and they garble proper nouns: the model and API names that the speaker announces appear as "Carbon", "Argon", "Decision" and "Gemini 4", and "Pi" as a harness is clear only from context. This note therefore never states which model produced a result beyond "the newest Google model the talk shows" and "its older Flash-class predecessor". Numbers read from captions are marked **caption**; a spoken number that no post repeats cannot be cross-checked and is **speaker's claim**. The slides and demo traces were not seen.

## Who and what

| Fact | Source |
|---|---|
| Title "I deleted 90% of my harness (And It Got Better)"; speaker Philipp Schmid, Google DeepMind; channel AI Engineer. The description lists his site, GitHub and the Code Mode post under "Speaker info". | YouTube page `<title>` and `shortDescription` |
| Description: compares four harnesses across "roughly 350 coding, knowledge work and terminal tasks", shows stronger models combining work through Bash, and argues accuracy alone misses the cost of orchestration and that every new model is a reason to retest the tools and instructions around it. | YouTube page `shortDescription` |
| Eight chapters, from "Introduction" (0:00) to "Code Mode, MCP and what comes next" (13:58); the length is therefore about 14 to 15 minutes or more. | YouTube page `shortDescription` |
| The speaker says the talk was given on 11 November (the year is not spoken in the captions). | Captions |

## The speaker's claims, and what each rests on

Labels: **verified** = checked against a primary source; **speaker's claim** = his account of his own experiment, not independently checkable here; **unverified** = could not be checked.

### 1. How models learn agentic work

- Post-training gives the model a task, a tool set, a compute environment and a verifier; the model is updated from the verifier's score, and nobody tells it which tool to use. **Speaker's claim** (a simplified description; no paper is cited in the talk or the posts read).
- Two ways to make one repository change: dedicated read and edit tools took about 10 turns and about 10 times the tokens, one inline Bash script took two turns. **Speaker's claim**, one illustrative example (**caption**), no task named.

### 2. One tool, Bash

- His experiments rebuild a coding harness about every six months; the latest gives the agent only a Bash tool (command, description, a time threshold after which the call returns a file handle for the still-running process) plus a `view media` tool for images, because `cat` of a PNG fills the context with bytes. **Speaker's claim** about his own build. The posts confirm the shape: [How Foundational Models Became Superhuman in Bash](https://www.philschmid.de/superhuman-bash) says he removed every model-facing tool except `bash` and a media viewer and that task completion stayed in the same range; the post gives no task count, token or cost figure and links no repository or benchmark.
- No sub-agent, planning or memory tool is needed: the CLI agent can run itself through Bash, and the file system carries the plan and notes. **Speaker's claim.**
- The earlier Agent Harnesses post ([Agent Harnesses](https://www.philschmid.de/agent-harness-2026), 2026-01-05) states the same direction and cites others' removals: Manus rebuilt its harness five times in six months, LangChain re-architected one agent three times in a year, and Vercel removed 80% of its agent's tools. Those three claims are the post's own, taken from talks it links; only the Vercel one was followed (next row).

| Technical claim | Primary source | Result |
|---|---|---|
| Vercel removed most specialised tools from its text-to-SQL agent and kept one bash-execution tool; success went from 80% (4 of 5 runs) to 100% (5 of 5), time from about 275 s to about 77 s, tokens from about 102k to about 61k, steps from about 12 to about 7. | [Vercel, "We removed 80% of our agent's tools"](https://vercel.com/blog/we-removed-80-percent-of-our-agents-tools) | **Verified** that the post says so. Five runs of one internal agent on one task type is an anecdote, not a benchmark. |

### 3. Shorter system prompts

- A chart of coding-agent system prompts shows them growing through mid-2025 and shrinking since, "because what the prompt used to say is now part of the model". **Speaker's claim**; the chart (about 100 tokens per dot) was not seen. No prompt text was compared here.

### 4. The comparison: accuracy equal, cost not

- Setup: his own set of about 350 tasks (coding, knowledge work, terminal), run once each, with four harnesses: Bash only (plus the media tool) and three with structured file tools; scores were "roughly identical" and he attributes the differences to single-run noise. **Speaker's claim** (**caption**; the eval set is not published).
- Result: with Bash only, tokens per task fell, the cache hit rate rose and tasks cost "almost 2x" less than with richer tool sets. **Speaker's claim** (**caption**; no table was readable). His own caveat, stated in the talk: more samples per harness are needed to separate noise from effect.
- On a coding task from a public benchmark (the captions read "Deep SVE", unresolved), the structured-tool run read files in parallel but then made one edit per turn, using more tokens, turns and time. **Speaker's claim**; the benchmark name is **unverified**.

### 5. Stronger models chain more commands per call

- A Flash-class model in the Pi harness used the same number of model calls, tool calls and tokens with default tools or Bash only; the newest model used fewer of each, and with Bash only wrote one inline Python script that made all the edits in one call. The captions give 2.2 to 3.7 commands per Bash call for the newer model against 1.3 to 1.8 for the older, and "up to 3x less tokens" against the same model with structured tools. **Speaker's claim** (**caption**; demo recorded and sped up; the numbers are spoken once and no post repeats them).
- His conclusion: the better the model, the fewer tools it needs, and the harness should be retested at every new model. This is an opinion resting on 4 and 5; it is not a measured law.

### 6. Measure tokens, not only accuracy

- Because models are now accurate, harnesses look equal on score; a harness that is more complicated to use makes the model "work around it" and spend more turns and tokens. He expects 2027 to be about tokens per task. **Speaker's claim.** The Agent Harnesses post adds that leaderboards hide drift after the 50th or 100th tool call, and that a harness is one way to see it (same post).

### 7. Code Mode, MCP and what comes next

- He expects a move from Bash to model-written TypeScript or Python in a sandbox ("Code Mode"), with MCP returning structured output so scripts can chain calls, and says a typed layer lets the host see and police every call, which opaque Bash does not. His [Code Mode post](https://www.philschmid.de/code-mode) says the same and adds Factory's report of +3.5 points on Terminal-Bench and 15% less model spend, and a list of harnesses and frameworks using it. Those Factory numbers are the post's quotation of a third party; not followed here.

| Technical claim | Primary source | Result |
|---|---|---|
| MCP servers can declare an `outputSchema`, so the model and client know the result shape; servers must conform, clients should validate. | [MCP tools specification (draft), "Output Schema"](https://modelcontextprotocol.io/specification/draft/server/tools#output-schema): "Servers **MUST** provide structured results that conform to this schema. Clients **SHOULD** validate structured results against this schema." | **Verified.** The same page also says `structuredContent` is server-produced result data, unrelated to the LLM's structured outputs. |
| Clients treat tool annotations as untrusted unless from trusted servers. | Same page, "Tool": clients "MUST consider tool annotations to be untrusted unless they come from trusted servers." | **Verified**; this is the rule ADR 0030 already cites. |
| MCP has no progressive disclosure built in; load servers per task or per sub-agent. | [Schmid, "use MCP servers"](https://www.philschmid.de/use-mcp-servers): "Unlike Agent Skills, MCP servers don't come with progressive disclosure out of the box." The post gives no numbers. | **Verified** as his statement; it is advice, not a measurement. |
| Bash calls are "very hard to understand" and a typed layer lets the host watch each call. | Speaker's opinion (caption). The Code Mode post says a host bridge can inject credentials, validate schemas and require confirmation for destructive calls. | Opinion; consistent with ADR 0006, where the adapter allows tools by exact name. |

## What could not be checked

- **The video's numbers.** The 350-task set, the four harnesses, the 2x cost, the 2.2 to 3.7 and 1.3 to 1.8 commands per call and the "up to 3x" are spoken claims with no table, data or harness found. The speaker's site lists no post for this talk; the three posts nearest to it (Bash, Code Mode, Recursive Self-Improvement) were read or listed and none carries these figures.
- **Which models.** The captions garble the model names, so no model-specific statement is recorded.
- **Slides and demo traces.** Not seen.
- **Manus, LangChain and Factory numbers.** Quoted from his posts; their talks and report were not opened.
- **Whether any of it holds for a local model.** All of the evidence is on frontier Google models. His own Flash-class demo showed no gain from Bash only, which points the other way for weaker models, but it is one recorded demo. Nothing here says anything about Qwen-class models; that is Warden's to measure (ADR 0018).

## What applies to Warden, and what does not

Warden's goals here are the tool surface of each AI-facing function (ADR 0030, ADR 0034) and the harness's cost and turn behavior (PRD sections 9 and 11), on local models.

| Finding | Bears on Warden? | Where |
|---|---|---|
| Accuracy can be equal while turns and tokens differ by about 2x, so a comparison of tool surfaces that reports only agreement hides the cost. | **Yes, as a measurement rule.** PRD section 11 **[H]** already compares tokens, tool calls and wall time on the cases both configurations passed; the finding is the reason to say, in the same place, that this is mandatory for any tool-shape change and that turns per resolved task is a reported figure. Warden's local tokens carry no charge (PRD section 1), but turns cost wall time and context. | PRD section 11 **[H]** (one sentence); ADR 0030 section 2. |
| Tool shape (dedicated file tools against a Bash tool) changes turns per change; he found it on frontier Google models, Vercel on one internal agent. | **Yes, as a candidate arm, not a decision.** Implement and Rework write files through contained file tools today (ADR 0030, ADR 0034). ADR 0006 already records that the OpenCode permission set has a `shell` action with a resource pattern. A shell arm on the Implement and Rework replay set, against the file tools, joins or does not by the same replay as any MCP server. Nothing is adopted. | ADR 0030 section 2 (a "shape arm" bullet). |
| Opaque shell calls cannot be classified by exact tool name, which is how ADR 0030 decides what is read-only. | **Yes.** This is the cost on the other side of the arm: a shell tool joins Triage or Review only if its allowed commands are named like any other tool and the sandbox still contains it (ADR 0004); for Implement and Rework the OS boundary already contains it. He makes the same point about Bash in the talk. | ADR 0030 section 2 (same bullet). |
| MCP `outputSchema` gives results a shape the client can validate. | **Already covered.** ADR 0030 judges an MCP server by replay and preflight; whether a candidate server declares an `outputSchema` is a fact to record when it is evaluated, not a decision. | none |
| Delete the harness as each model improves; retest at every new model. | **Matches existing rule, no change.** A new model starts paused and is qualified on its configuration (ADR 0022), and its interaction profile is per model (ADR 0033). The talk's evidence is on frontier models; Warden does not remove tools because a frontier model needed fewer. ADR 0034 requires that each function gets the tools it needs, and "fewer tools" is a result to be measured on the local model, never assumed. | none |
| Shorter system prompts as models improve. | **No change.** No Warden prompt was compared; ADR 0028 and ADR 0033 govern prompts and profiles per model, by measurement. | none |
| Code Mode (model-written TypeScript or Python in a sandbox). | **Not applicable now.** It is an expectation about 2027 and an architecture, with the only numbers a third party's. Warden has no skill or code-execution surface decision to change on this evidence; a code-execution surface would be one more candidate for the same replay route if the owner wants it. | none |
| Sub-agent tools are unnecessary because the agent runs itself; planning and memory go to the file system. | **No change.** Warden sessions are fresh and the writer and ledger own state (ADR 0012); this note's evidence says nothing on that. | none |
| Gemini model and API announcements in the opening minutes, free credits at the end. | **No.** Announcements and a promotion. | none |
