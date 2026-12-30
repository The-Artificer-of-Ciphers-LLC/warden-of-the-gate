# Talk Research: "Judgement Is the Last Job": Ishaan Dey, Google DeepMind

> **Note added 2026-12-29.** The open question whether scaffolding for a weaker model can later be dropped is answered by [ADR 0044](../adr/0044-every-part-must-beat-its-absence-on-replay.md) item 1.

**Source:** AI Engineer Code Summit 2026 (San Francisco), Thursday 12 November 2026, 2:55 to 3:15 pm, Mainstage (Continental 4-6), a 20-minute stage talk (https://ai.engineer/code/2026/llms-full.txt, session and speaker entries). The AI Engineer channel posted the recording on 2026-12-05; the video page gives a length of 837 seconds (13:57).
- Video: https://www.youtube.com/watch?v=JNcLmpm7Gds
- Transcript: English auto-generated captions with caption times, fetched 2026-12-05 with the Python `youtube-transcript-api` package (405 caption lines, complete to the closing thanks at 13:39). Timestamps below are the video clock. The transcript is not copied into the repo (this note paraphrases it), so these timestamps cannot be re-checked from the repo; re-fetch from the video URL. Slides were not seen.

**Speaker:** Ishaan Dey, software engineer at Google DeepMind, working on Antigravity (the speaker's own account at 0:14; the conference's speaker page says the same). He previously worked on v0 at Vercel and at Windsurf, per that page. Everything he shows is Google's product, so "build like this" is also a product account.
**Researched:** 2026-12-05.
**Confidence:** HIGH for what the talk says (full transcript read; one auto-caption copy). HIGH that Antigravity ships plugins and a `/swarm` command (Google's own docs, below). LOW for every claim about outcomes inside Google: the talk gives numbers or examples only as assertions. MEDIUM-LOW for relevance to Warden: it is a product-design talk with almost no mechanism, and what mechanism it names (model-run orchestration) is one Warden already rejects.

> **Status: PROPOSED.** Nothing here changes code, an ADR or the PRD. No ADR or PRD change is proposed; two optional notes are listed under "Relevance to Warden".

## What the speaker claims (transcript, not verified)

Product-building
1. Building used to be expensive, so teams spent their effort up front deciding what to make; that has flipped, and something can now exist immediately and be tried and felt [1:20-1:54].
2. The danger is that this makes it easy to stop thinking and accept what the agent returns; when anyone can make anything, knowing what is worth making matters more [1:56-2:14].
3. Judgement or taste has no single definition, and that is fine [2:14-2:26].

Lesson 1, scale with intelligence [3:21-7:00]
4. Earlier in the year, as models improved, Antigravity added systems for agents to coordinate and orchestrate each other; that was "prescriptive" because the models needed it then. More recently this is the agent-swarm feature, in which constraints are relaxed and more agents work together [4:06-4:44].
5. Choices made for weaker models can become obsolete. Example: queueing instructions one at a time was right when models could not take the whole intent; now give the agent the intent at once and let it decide whether to spawn worker agents or wait [5:19-6:25].
6. Build neither too far in the past (obsolete) nor too far ahead (impractical); re-test assumptions and rebuild foundations [6:36-6:58].

Lesson 2, a platform for ambition [7:02-9:15]
7. Extensibility lets users build specialised tools (a personal dashboard, a designers' demo tool, science plugins), and some of that flows back into the core product [7:54-9:11].
8. The agent-swarm feature "actually started as a plugin" through the extensibility system [8:47-8:52].
9. Antigravity ships to over 100,000 people inside Google, who use it in ambitious ways, giving a feedback loop with the model research team [2:55-3:12].

Lesson 3, judgement [9:15-13:39]
10. As software factories take over more of engineering, the remaining value is human judgement. An agent asked to "make this better" will do everything, possibly rewrite the deck in another language; not every problem needs solving [9:44-10:07].
11. Worked example: the agent-manager interface. Adding detail and knobs everywhere is the agent's reading of "better"; the team's reading was a simpler view showing only the latest semantic step, with less cognitive load [10:07-11:15].
12. Try many directions quickly, then stop, think, pick one and go deep; being finished creating is not being done [11:38-12:17].
13. Google results attributed to this approach: improvements to YouTube, better video decoders, memory optimisations [12:47-12:54]. No detail, measure or source was given.
14. Closing: solve real problems, use good product thinking, "Protect your judgment" [13:27-13:39].

## Verified against primary sources

| Claim | Source | Result |
|---|---|---|
| Talk, speaker, slot, room, venue | https://ai.engineer/code/2026/llms-full.txt | Confirmed: Thu 12 Nov 2026, 2:55 to 3:15 pm, Mainstage; speaker listed as software engineer, Google DeepMind, building Antigravity. |
| Antigravity has an agent-swarm feature [4:28] | https://antigravity.google/docs/swarm/ | Confirmed, in preview. A coordinator splits the task across named workers on a shared message board; a `@verifier` is usually added per two to four workers; "the coordinator doesn't do the technical work itself" and judges what comes back. Each worker is its own agent, so quota is used much faster than in one conversation. |
| Extensibility by plugins [7:57] | https://antigravity.google/docs/plugins/ and https://antigravity.google/docs/build-plugins/ | Confirmed. A plugin bundles skills, MCP servers, custom agents and subagents, rules and lifecycle hooks (`PreToolUse`, `PostToolUse`, `SessionStart`, `Stop`) in one versioned unit, installable from a marketplace, GitHub or a local directory. |
| Other orchestration modes exist beside swarm | https://antigravity.google/docs/swarm/ (comparison table) | Confirmed: subagents, `/boost`, `/swarm`, `/teamwork`; the last uses separate Critic, Challenger and Auditor roles per milestone. |

## Not traced: unverified claim by the speaker

- That the swarm feature started life as a plugin [8:47]. Google's docs describe the feature today, not its history. Internal history; not checkable.
- Over 100,000 internal users [2:59]; the "ton of value" inside Google [4:34, 8:52]; the YouTube, decoder and memory results [12:47-12:54]. Self-reported, no source, no measure.
- That relaxing constraints and letting the agent decide its own orchestration is the better pattern for stronger models [4:37, 6:07-6:23]. The talk offers a reasoning, not a comparison or measurement. Google's own swarm docs say quota is used much faster, so it is not free.
- That the redesigned agent-manager view is better than the knob-heavy one [10:35-11:15]. No usability or outcome data; presented as the team's judgement, which is the talk's point.
- The talk's list of "what is left for humans" is judgement and taste; no definition or procedure is given, so nothing here can be turned into a rule.

## Relevance to Warden

The talk is closest to Warden's reason for a human gate and furthest from its mechanism. Verified ideas (Antigravity's swarm, plugins) are product facts and touch Warden only through settled decisions.

| Talk idea | Warden today | Verdict |
|---|---|---|
| Humans keep the judgement of what is worth building; agents will happily do too much [9:44-10:07] | PRD section 3: boundary changes floor at a maintainer decision, and feature or enhancement scope and acceptance criteria require approval (PRD lines 106-108); [ADR 0015](../adr/0015-contract-review-human-gate.md); [ADR 0020](../adr/0020-review-attention-and-maintainer-understanding.md) (the maintainer chooses which code they keep reading) | **Confirms** in spirit; Warden is stricter, because the gate is configured paths and approval states, not a person's taste. The talk offers no mechanism to add. |
| "Not everything needs solving" [10:03] | Feature and enhancement scope needs approval; wontfix stays a maintainer decision (PRD line 108) | **Confirms**; no new rule. |
| Let the agent decide its own orchestration and spawn workers [6:07-6:23]; swarm with a coordinator that judges worker output [4:28, swarm docs] | Warden's sequencing is code, not a model; model verdicts do not set gates ([ADR 0008](../adr/0008-tiered-autonomy-and-merge-gates.md)); candidate choice is "by deterministic evidence only, never by a model's judgment" (PRD line 236, [ADR 0025](../adr/0025-several-candidates-chosen-by-evidence.md)); the Cefalu and Horthy note already records the model orchestrator as not adopted | **Contradicts** (by design). The coordinator-judges-workers pattern is the one Warden's gates are built to avoid. The talk gives no evidence that would change that; it is an unmeasured product assertion. |
| Re-test assumptions made for weaker models; rebuild when models improve [5:50-6:58] | [ADR 0022](../adr/0022-new-model-starts-paused.md) and [ADR 0018](../adr/0018-measured-not-estimated.md): a changed model, harness or prompt re-qualifies on replay; [ADR 0033](../adr/0033-per-model-interaction-profile.md) (Proposed): one recorded interaction profile per pool model; see also [Shihipar, bitter lesson](TALK-SHIHIPAR-SWEET-BITTER.md) | **Confirms** and adds one open question below. Warden requalifies a model; whether scaffolding written for a weaker model can later be dropped is not stated in those ADRs. |
| Plugins let users extend the product, some flows back [7:54-9:11] | [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md): tool surface is configuration, and an MCP joins only after replay | **Confirms** the extension model is configuration-first; Antigravity plugins include lifecycle hooks that can block tool calls, similar in effect to Warden's executor-owned gates, but Warden's gates are not user-extensible and the talk does not argue they should be. |

**Suggested changes, as PROPOSALS (nothing edited):**
1. **No ADR or PRD change.** Nothing verified in the talk contradicts or extends a decision.
2. **Optional question for the owner, not a change.** ADR 0022 requalifies a new model on replay. A model change is also the moment the speaker says earlier workarounds become obsolete [5:50-6:25]. If the owner wants this tracked, a possible addition is a note that, after a requalification passes, the replay report can also be run with one scaffold (a prompt rule from [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md), or a profile entry from ADR 0033) removed, to see whether it still earns its place. This follows ADR 0018's measure-before-deciding rule; the talk does not show it works, and no threshold is proposed (any threshold would need to come from the model's own documentation or a measurement). Whether this is worth doing at all is a question for the owner.

Not proposed: a model coordinator, relaxing a gate because a model improved, or any quota or agent-count limit.

## What NOT to take

- **Relaxing constraints as models improve** as a Warden policy. Gates stay code and measured evidence; only the owner changes the model.
- **The Google outcome claims** (YouTube, decoders, memory) as evidence of anything; no source or measure.
- **"Judgement" as a gate.** The talk never says how a human's judgement is recorded or checked; Warden's maintainer decisions are recorded states, and that is where it should stay.

## Unverified

- Everything in "Not traced" above.
- Caption recognition: the product name was captioned "Anti-Gravity" and read as Antigravity; "Ishan" read as Ishaan, as in the conference listing.
- Whether Antigravity's swarm docs describe the same version the speaker showed: the docs were read 2026-12-05 and the product is in preview.
