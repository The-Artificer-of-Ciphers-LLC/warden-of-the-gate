# Every AI-facing function gets the tools, MCP servers and skills it needs

- **Status:** Decided by the owner (2026-12-07). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-07
- **Decided by:** @trek-e
- **Builds on:** [ADR 0004](0004-local-first-open-harness-runtime.md) (isolation), [ADR 0006](0006-agentrunner-adapter-seam.md) (tool permissions live in the adapter), [ADR 0013](0013-code-lookup.md) (prefetched lookup), [ADR 0018](0018-measured-not-estimated.md) (measured, not estimated), [ADR 0022](0022-new-model-starts-paused.md) (qualification covers the configuration), [ADR 0030](0030-tool-surface-is-configuration-mcp-joins-by-replay.md) (how a tool or server joins)
- **Issues:** [#112](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/112) (replay and triage evidence), [#293](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/293) (the missing skill mechanism)

## Context

The owner never decided that Warden's model sessions are tool-less or patch-only. The first Review slice (2026-11-18) ran on the patch alone, Triage ran with no tools unless a repository snapshot was supplied, and ADR 0006 and ADR 0013 described the session as tool-less. That description was inherited as if it were a requirement, and weeks of replay tuning ran inside it. The owner's instruction, given repeatedly: sessions are not to be tool-less; models get tools by default.

## Decision

For every function of Warden that interacts with an AI (Triage, Implement, Review, Rework, Retro, replay, decision and design cards, and any future one) the AI has all the tools, MCP servers and skills it needs to solve the issue it is given.

- **Default.** Triage and Review sessions have `read`, `glob`, `grep`, `shell` and `subagent` (`REVIEW_REPO_TOOLS`) whether or not a repository checkout exists, and the lookup clone checkout under `./repo` whenever one is available, in live runs (`--lookup-clone`) and in replay. Implement and Rework also have `shell` and `subagent` alongside their contained file-writing tools. A function that needs more (an MCP server, a skill, a further tool) gets it by the route below, not by an argument that sessions should be small.
- **Replay matches live.** Replay runs with tools on. The old patch-only mode survives only as the explicit `--patch-only` opt-out of `warden replay`, for comparison; it is not a default and not a baseline to be preserved.
- **No tool-less framing.** Wording that presents a tool-less or patch-only session as a design constraint is wrong and is removed from the PRD, the ADRs, prompts and code comments. Where a historical experiment ran without tools, it is described as that experiment.
- **No caps.** No cap, limit or timeout is added for tool use unless the model defines it or it is measured (ADR 0018; owner ruling 2026-11-29).

## What does not change

- **Containment.** Tools are named allows over a deny-by-default permission set inside the ADR 0004 Seatbelt sandbox. Review and Triage can execute commands but their packet and `./repo` checkout stay read-only; temporary files go to the sandbox scratch directory. Implement and Rework can write their workspace, except for frozen paths. No GitHub write credential enters a session (ADR 0011); effects go through the writer (ADR 0012).
- **How something joins.** ADR 0030 still governs: the tool surface is recorded with each session's provenance and is part of the configuration a qualification covers; an MCP server or skill joins or leaves by replay on the available local model, with and without it; Warden classifies tools by exact name, never from a server's annotations; preflight fails closed on an unrecorded server or tool.
- **Skills.** The skill mechanism is built for Triage, Review, Implement and Rework (trusted-base skills assigned by id); its design is [ADR 0035](0035-skills-are-trusted-base-guidance-loaded-by-task.md) (issue [#293](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/293)); this ADR makes it a requirement of the same rule.
  - *Evidence for the open design (2026-12-08, [Kephart note](../research/TALK-KEPHART-BUILD-YOUR-OWN-AGENT-HARNESS-EVE.md)).* The eve framework's documentation shows one working shape: skills follow the Agent Skills format, the model sees each skill's name and description and loads the body on demand, and loading adds instructions, never tools. Whether Warden's local model loads a skill reliably is unknown until replay measures it. Whatever shape is chosen, the replay record shows per case whether a skill was loaded, so a skill is judged on the cases where it was used and on those where it was not.
  - *Second shape (2026-12-08, [Lawrence note](../research/TALK-LAWRENCE-APPLE-AGENTIC-CODING-PRACTICE-EPISODE-1.md)).* Apple's Xcode documentation shows skills reaching the agent by two routes: applied from the prompt, and chosen by name with a slash command; they are exportable, and a plug-in bundles skills with MCP servers and subagents that the user installs component by component. How Xcode makes the automatic choice is not documented in what was read: unknown. Whether Warden's local model picks a skill from a prompt is not known until replay measures it; the per-case loaded-skill record covers both routes.

## Consequences

- Replay results measured before 2026-12-07 for Triage (no tools) and for Review without a checkout describe the old mode, and are comparable to current runs only through `--patch-only`.
- The configuration key already includes the tool surface (ADR 0030), so this default is a new configuration for qualification purposes.
- Measured on Triage, 2026-12-07 ([report](../research/QWEN4-TRIAGE-TOOLS-DEFAULT-112-2026-12-07.md)): three runs with tools agreed with the recorded decision on 20, 20 and 21 of 30 cases against 21 patch-only the same day, so no agreement difference is measurable at that number of runs. A tools session made about 28 tool calls and took 16 to 17 model turns against 1, and tools add a rejection class: a cited path absent from the snapshot was 38 of the 48 rejected replies. After the repair prompt began naming the valid path form, no whole attempt was rejected in 90 case-runs ([report](../research/QWEN4-TRIAGE-REPAIR-PROMPTS-112-2026-12-07.md)). Not shown: that tools cannot help Triage; the cases a repository can settle were not separated from the maintainer-policy cases.
