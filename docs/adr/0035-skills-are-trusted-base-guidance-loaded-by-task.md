# Skills are guidance read from the trusted base, assigned to a task by name, and judged by replay

- **Status:** Open, revised as evidence arrives (2026-12-09). Alpha: edited in place, no acceptance gate.
- **Date:** 2026-12-09
- **Builds on:** [ADR 0034](0034-every-ai-function-gets-the-tools-it-needs.md) (every AI-facing function gets the skills it needs), [ADR 0030](0030-tool-surface-is-configuration-mcp-joins-by-replay.md) (how something joins: by replay, by exact name, recorded in provenance), [ADR 0010](0010-yaml-business-rules.md) (one home per setting), [ADR 0018](0018-measured-not-estimated.md) (measured, not estimated)
- **Issue:** [#293](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/293) (the missing skill mechanism)
- **Evidence:** [Kephart note](../research/TALK-KEPHART-BUILD-YOUR-OWN-AGENT-HARNESS-EVE.md), [Lawrence note](../research/TALK-LAWRENCE-APPLE-AGENTIC-CODING-PRACTICE-EPISODE-1.md), [Poehnelt note](../research/TALK-POEHNELT-FINISHING-AGENT-MIGRATIONS-AST-GREP.md), and the OpenCode capability spike on PR 296 (OpenCode 2.4.1, Qwen4: skills are found under `<XDG_CONFIG_HOME>/opencode/skills/<id>/SKILL.md` and scoped with `skill@<id>`)

## Context

ADR 0034 makes skills part of the rule that every AI-facing function gets what it needs, and says the mechanism's shape is open. No code loads a skill today. The owner's position is that skills guide models and are valuable; the absence was never a decision.

Three documented shapes exist, none measured on Warden's local model: the eve framework (name and description visible, body loaded on demand, loading adds instructions and never tools), Xcode (applied from the prompt or forced by a slash command, exportable, bundled in plug-ins), and the migration skills in the Poehnelt benchmark (frontier models only, the speaker's own data).

## Decisions

1. **A skill is a directory with a `SKILL.md`** in the Agent Skills format: a name, a description, and a body of instructions. A skill adds guidance. It never adds a tool, an MCP server or a permission; those stay governed by ADR 0030.
2. **Two sources, both read from the trusted base.** Warden ships built-in skills with its own package. A governed repository supplies its own under `.github/warden/skills/<id>/SKILL.md`, read from the trusted base revision exactly as `.github/warden.yml` is (config/trusted.ts): never from a pull request head, never from the working tree. The governed-repository skills path joins `HUMAN_GATE_PATHS`, so a pull request that edits a skill needs the maintainer and a full review, like a policy file. `.claude/**` and `.opencode/**` are already human-gate paths.
3. **Assignment is by task and by exact id**, a `skills` list per task in `warden.yml` beside the tool surface, so a skill can be given to Triage and not to Review. An id that names no skill is a configuration error, and a task with no list gets none. Nothing is inferred from a skill's text.
4. **Delivery is a materialized copy.** The runner writes the assigned skills into the session's own config directory under the per-run scratch area and allows each by `skill@<id>`, as the spike did. The model sees names and descriptions and loads a body when it chooses. The session never reads skills from the workspace it works in. Whether OpenCode also discovers `.claude/skills` or `.opencode/skills` upward from an Implement or Rework working directory is untested through Warden; until measured, Warden must not rely on that discovery, and a check that no unassigned skill is loaded is part of the first implementation.
5. **Provenance.** Each session records the ids and sha256 digest of every skill it was offered, and the replay record shows per case whether each was loaded. A skill's digest is part of the configuration a qualification covers (ADR 0022), so editing a skill invalidates the claim the way a tool change does.
6. **A skill joins, changes or leaves by replay**, on the model the server lists ready, with and without the skill, on the same cases (ADR 0030). The result is judged on the cases where the skill was loaded and on those where it was not, with agreement, rejected replies, turns, tool calls and tokens recorded. No cap on skill count or size is set: a limit appears only if the model defines one or a measurement shows one.
7. **Failure is Warden's to fix.** A skill the model does not load, or loads and misreads, is a finding about the skill's description or Warden's prompt, not about the model.

## Open

- Whether a migration skill (a temporary skill tied to a ratchet, per the Poehnelt note) differs from a permanent one is not decided. The evidence is one speaker's own benchmark on frontier models. Until a replay shows a difference, one mechanism serves both.
- Whether Qwen4 loads a skill reliably from its description is unmeasured. The first replay arm answers it, with a skill's body also placed in the prompt as the comparison.
- Which built-in skills Warden ships first is not chosen; the first candidates come from rules the prompts already repeat (citation form for Triage, the review finding shape).
