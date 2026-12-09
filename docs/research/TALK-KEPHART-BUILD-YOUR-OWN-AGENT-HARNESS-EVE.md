# Kephart, "Build Your Own Agent Harness with eve and Vercel" (AI Engineer, Vercel)

**Domain:** What turns a working local agent loop into a company-wide agent: channels, per-user permissions, durable execution, a sandbox split from the credentials, and evals that stop a new tool or skill from breaking old workflows. Eve is Vercel's open-source agent framework.
**Researched:** 2026-12-08, against `main` at `bdac448`. Sources: the YouTube page for `8ySD9XA19_Y` (title, channel, oEmbed), the video's auto-generated captions as returned by Exa's page reader on the watch URL, and the owner's own documents: the Vercel announcement "Introducing eve 1.0" (2026-11-17), the eve documentation (`eve.dev/docs`: Skills, Connections, Human-in-the-Loop, Evals, Built-in Tools, MCP Channel) and the `vercel/eve` docs README.
**Confidence:** HIGH that the talk and the docs say what is recorded here. LOW as evidence for Warden's models: the talk reports no measurements, and eve is a hosted-company-agent framework.

> **What could not be seen.** The captions have no times, garble names and were returned capped at about 39,750 characters; the last part of the live demo and question time is not read. The slides and the demo screen were not seen; the demo is known only from the speaker's spoken narration. Model names spoken in the demo (the captions read "GPT-6 Luna" and "Opus 55") are not checked and are not used. No number from the talk is used.

## Who and what

| Fact | Source |
|---|---|
| Title "Build Your Own Agent Harness with eve and Vercel", speaker Owen Kephart of Vercel, uploaded by the AI Engineer channel. | YouTube oEmbed for the video id |
| Kephart is one of nine authors of the eve 1.0 announcement. | [Introducing eve 1.0](https://vercel.com/blog/eve-is-now-generally-available), 2026-11-17 |
| eve 1.0 is the open-source framework for production agents; the harness is "the loop that calls models, runs tools, and delegates work to subagents". | Same post |

## The speaker's claims and what each rests on

Labels: **verified** = matches the owner's docs; **speaker's claim** = his account of Vercel's use, not checkable here; **unverified** = could not be checked.

| # | Claim in the talk | Primary source | Result |
|---|---|---|---|
| 1 | An agent core is a loop: instructions, tools, skills loaded on demand. | eve docs, Skills: skill names and descriptions go in the system prompt and the model loads one with a tool call. | **Verified.** |
| 2 | Approval is enforced by the framework, not decided by the model; a call waiting for approval has not started. | eve docs, Human-in-the-Loop: a call that waits for approval has not started, and a denied call never runs. | **Verified.** |
| 3 | The loop (with credentials) runs in a trusted host; shell and file work runs in a separate sandbox with no credentials. | eve docs, Built-in Tools, "Agent loop and sandbox": provider keys and connection credentials stay in the app runtime; the sandbox holds files and processes without app secrets. | **Verified.** |
| 4 | Tool calls to external services use the asking person's own credentials, not one service account. | eve docs, Connections: a connection credential belongs to the app or to the user; user-scoped connections need a signed-in user. | **Verified** as a feature; that Vercel's company agent relies on it is the **speaker's claim**. |
| 5 | Evals assert which skill loaded and which tool was called, and can use an LLM judge. | eve docs, Evals: `t.calledTool`, a `judge` field; Skills page: `t.calledSkill`; `eve eval --strict` in CI turns score misses into failures. | **Verified.** |
| 6 | Adding one skill with an over-eager description, or adding 50 tools to a 10-tool harness, can degrade workflows that worked. | No source. The docs describe deferred skills for an agent with many skills but give no measurement of interference. | **Speaker's claim**, an anecdote with no data. |
| 7 | The industry is converging on separating the loop from the compute. | No source beyond eve's own design. | **Unverified.** |
| 8 | Ambient listening: a small decision model screens each channel message and only candidates start a turn. | Eve 1.0 post, Ambient mode. | **Verified** as a feature. The talk's own wording about it was partly lost in captions. |
| 9 | Vercel treats the company agent as critical infrastructure and opens incidents when it is slow or odd. | None. | **Speaker's claim.** |

Eve facts the talk does not state but the docs do, which bear on the skill gap: loading a skill adds instructions, never tools; skills follow the Agent Skills standard, so a skill written for another client works unchanged; a skill can be marked deferred and found by a search that covers skills and tools together; a skill belongs to the agent that declares it (Skills page).

## What matches Warden, and what does not

| Finding | Bears on Warden? | Where |
|---|---|---|
| Eve gives every agent its tools, MCP connections and skills as files, and tests them by evals before they reach users. | **Yes, corroborates ADR 0034 and ADR 0030.** Warden's rule (every AI-facing function gets what it needs; a tool or skill joins by replay with and without it) has the same shape: capability is added freely and measured on a fixed set. | ADR 0030 (one added paragraph) |
| A skill's effect depends on whether the model loads it, and an eval can assert that it did. | **Yes.** For replay to credit or blame a Warden skill, the record must show whether it was loaded per case. This follows from the with/without comparison; it adds a recorded field, not a limit. | ADR 0030, ADR 0034 |
| A skill mechanism that exists in the wild, with documented properties: description-triggered loading, instructions only, standard format, per-agent scope. | **Yes, as input to the open design in #293**, not a decision. Whether Warden uses description-triggered loading, another trigger, or prefetch is for replay on the available local model to say. | ADR 0034 (skills bullet), issue 293 |
| Credentials stay out of the model's compute; approval is a framework gate the model cannot bypass. | **Corroborates existing decisions** (ADR 0004, 0008, 0011, 0012). No change. | none |
| A person's own permissions instead of a service account; channels; Slack and Teams; workflows on serverless compute that park for days. | **No.** Warden has one GitHub App identity with writes through one writer, runs local-first, and has no chat surface. Different problem. | none |
| Eve's `auto()` approval uses a decision model, and policies may read a server's tool annotations. | **No.** ADR 0030 classifies tools by exact name and never from a server's annotations; this is the opposite choice and Warden keeps its own. The decision-model idea is already ADR 0019's. | none |
| Self-modification: the agent proposes edits to its own source as a draft pull request that people review. | **Already Warden's direction** (harness and prompts are reviewed and fixed through PRs). Nothing to add. | none |
| The tools-grow and zealous-description anecdotes. | **Not recorded as fact.** No data. Warden's own with/without replay measures this for the local model. | none |
| Hosting on Vercel, free credits, the demo's model choice. | **No.** | none |

## What was changed in the docs

- ADR 0034 ("Skills" bullet): records the documented eve skill design as evidence for the open #293 design, and that the replay record shows whether a skill was loaded. Open, not decided.
- ADR 0030 (join route): the route covers a skill, and the per-case record names tools called and skills loaded.
- This note, with links in `README.md` and `docs/research/SUMMARY.md`.
- The PRD is unchanged: its Tools sentences already cite ADR 0034 and name skills.

## What was left out and why

Per-user credentials, channels, durable workflows, the Slack simulator, hosting, `auto()` approval and annotation-based policy (different problem, or opposite to ADR 0030); every number or anecdote with no source (claims 6, 7, 9); the end of the transcript and the slides (not read).
