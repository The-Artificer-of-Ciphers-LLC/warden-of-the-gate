# Reviewer code lookup: a prefetched, compiler-backed context pack

- **Status:** Draft; built offline and checked on the 32 P7 PR cases without a model (see Evidence). Model effect measured 2026-11-28: worse than no pack (2 of 14 known defects found with it, 6 of 14 without, same model and settings). Not used for review until a variant beats the patch alone.
- **Date:** 2026-11-20
- **Decided by:** @trek-e (approved the design in the project thread, 2026-11-20)

## Context

**Current implementation:** the original patch-only description
below is historical. Sessions have tools by default (`read`, `glob`, `grep`), and
Review gets a read-only head snapshot whenever a lookup clone is available; the
old patch-only mode remains only as the explicit `--patch-only` opt-out of replay
for comparison. The prefetched pack is separately opt-in. See [ADR 0034](0034-every-ai-function-gets-the-tools-it-needs.md). The default inline
mode and experimental reference mode are described in the
[replay reference](../replay-reference.md). Findings on affected readable files
may be kept off-diff; scope and citation rules are not limited to changed lines.

The P7 holdout after tuning found 0 of 8 expected defects across 14 PR reviews. The reviewer saw only patch hunks with three lines of context and was run without tools in that experiment, so it could not see a caller, a definition, a lint rule or a file the change names. The PRD requires robust, revision-bound code lookup with precise and heuristic answers labeled; the P0 lookup proof (ADR 0004 proof record) showed the TypeScript 6.0.3 LanguageService answers definitions and references exactly within a program. ADR 0004 left code intelligence without an owning ADR; this is it for the baseline. The graph-provider comparison (Atlas, SCIP or CodeGraphContext) stays open.

## Decision

- **Prefetched lookup.** When `--context-pack` is selected, Warden builds a ranked, budgeted, cited pack from the PR head and inlines it after the patches. The original experiment gave the session no tools; sessions now have the read-only tools by default alongside any pack.
- **Three labeled tiers.** `precise`: the repository's own tsconfig program in the pinned TypeScript (7.0.2 since 2026-12-05; definitions and implementations rebuilt on its API, see `docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md`). `inferred`: a Warden-built `allowJs` program over JavaScript outside the tsconfig (compiler-derived, treated as heuristic). `text`: bounded exact-token search for Markdown, YAML, JSON, shell and anything outside both programs. P0 refused files outside the program; here they get a labeled lower tier instead, because 914 of the pilot's files are `.cjs` outside its tsconfig.
- **What a pack holds, in rank order:** declarations the change removes that code still uses; definitions of identifiers on added lines that live outside the hunk (one hop through a local's initializer and through require/import bindings); uses of named functions the change edits; files the change names; the whole enclosing function of changed lines; text uses of distinctive tokens from non-code changes, and files named after APIs that have no in-repository definition (lint rules, guards). Changelogs and `.changeset/` are excluded from text search because they echo the change's own wording.
- **Budget:** 16,000 characters by default (`DEFAULT_CONTEXT_CHARS`, `--context-chars`). The former fixed 60,000-character prompt limit is gone (owner ruling 2026-11-29: no unmeasured limit); the pack is clamped to the room left only when an operator sets `--max-prompt-chars`, which has no default. A cut is stated in the pack.
- **Citations:** each item carries path, line span, tier, content sha256 and the head commit, and is re-verified against `git show <head>:<path>` before it enters the packet; a stale item is dropped and counted.
- **Containment:** the snapshot is `git archive` output (no `.git`, hooks, filters or scripts), made read-only; symlinks and paths resolving outside it are never read; repository compiler plugins and project references are ignored; only the pinned compiler's own lib files are read outside the snapshot. Warden fetches nothing: the operator keeps a local clone fetched (`--lookup-clone DIR`), and a head missing from it is reported.
- **Degradation:** a failed or impossible lookup costs no attempt; the review runs on the patch with `context: unavailable` (or `partial`) on the record and the draft card. Missing context is never "no references" and never helps authorize a merge.
- **Scope check:** findings must concern the change; findings on readable affected files may be retained off-diff and counted separately.

## Consequences

- `typescript` moves from devDependencies to dependencies (6.0.3 then: 24.3 MB unpacked, per npm; 7.0.2 since 2026-12-05, with a per-platform native binary package).
- Live `run --task review` gets context only with `--lookup-clone` for a clone the operator can fetch. A private pilot needs Contents read for the fetch, which is outside the approved App ceiling: an owner decision, not needed today. Since 2026-11-29 the pack itself runs only with `--context-pack` (it lowered agreement on replay, PR 187); `--lookup-clone` alone gives the reviewer every changed file whole and the repository at the head.
- Prompts grow by up to 16,000 characters; session time must be re-measured with the budgets work.
- Coexists with the separate optional base snapshot (`replay --context-repo PATH --bases FILE`). The pack is enabled separately by `--context-pack`; repository tools are granted when a snapshot is supplied. Required-context replay uses the review head and issue base from its set.
- Model-side file search is available when a snapshot is supplied; model-driven graph lookup, decision retrieval and SDK enforcement remain separate work. The verification executor runs repository checks.

## Evidence

- Offline tests: `packages/warden/test/lookup.test.ts` (tiers, containment, citations, ranking, budget cut, stale items, unavailable lookup, replay wiring).
- No-model check on all 32 gsd-core candidate PRs: `proof/p7/lookup-check.ts`, result `proof/p7/results/lookup-check-2026-11-20.json` (numbers and paths only). Every case's diff matched GitHub's change count; packs were 2,281 to 15,972 characters, built in 0.2 to 6 seconds, with a cut in 3 of 32 cases. The lookup rules were adjusted once after reading pack contents for all 32 cases (changelog noise, removed-symbol hits limited to code); no model results were seen.
- Model effect, 2026-11-28 (one run each, Qwen3.8-Flash-Next 4.7bpw, `main` at `0fff3e3`): with the pack the reviewer found 2 of 14 known defects and 12 of the 14 defect PRs came back "no findings"; without it, 6 of 14. Details and per-case results: [research note](../research/REPLAY-AGREEMENT-CAUSES-2026-11-28.md#measured-the-context-pack-2026-11-28-evening).
- Left open by the TypeScript 7 migration, 2026-12-05 ([report](../research/TYPESCRIPT-7-MIGRATION-2026-12-05.md)): Warden reads only the root `tsconfig.json`, so a file covered only by a nested or per-package tsconfig falls to the text tier (an owner decision, still open); the `tsgo` child's memory was measured on `packages/warden` only; the review-pack outcome was measured on a JavaScript repository only, not on TypeScript pull requests; and on TypeScript 7.1 `createProgram` could replace the synthesized-tsconfig workaround.
