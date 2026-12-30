# Project Research Summary

> **Historical (note added 2026-12-29).** The core of this file is a planning snapshot of 2026-11-10 for an earlier Claude Code design; talk entries were added until December. Where it differs, the [PRD](../prd/0001-warden-of-the-gate.md) and the ADRs replace it. Notes written since then are listed in the [README](../../README.md#research).

## TypeScript 7 migration of the lookup code (2026-12-05)

[Moving the lookup code to TypeScript 7](TYPESCRIPT-7-MIGRATION-2026-12-05.md)
records how the lookup tier, the review context pack and the P0 lookup proof were moved to the `typescript@7.0.2` IPC API (`typescript/unstable/sync`). That API has no go-to-definition, no go-to-implementation, no program from options and no `moduleResolution: node10`. Warden serves synthesized tsconfigs through the API's file-system callbacks, rebuilds definitions and implementations from the checker and find-references, and resolves the inferred tier with `bundler`, the closest to `node10` by measurement. Measured against 6.0.3: P7 review outcomes are equal on 32 of 32 PRs and the P0 proof passes 21/21 with the same results. Every per-position difference is classified better, equal or worse; a small set of worse ones comes from the TypeScript 7 checker's contextual typing. Primary sources and measured runs only.

## Dependabot auto-merge stalls under a strict policy (2026-12-05)

[Dependabot auto-merge stall and its documented fixes](DEPENDABOT-AUTOMERGE-STALL-FIX.md)
explains why behind-but-clean Dependabot PRs never merge under `strict_required_status_checks_policy`, which cause applies to this repo, and ranks the fixes (rebase-comment workflow, merge queue with an App token, `update-branch`, loose policy). Primary sources only; gaps marked UNVERIFIED.

## Repository protection (2026-12-05)

[GitHub repository protection setup](GITHUB-REPO-PROTECTION-SETUP.md)
records the rulesets, auto-merge, Dependabot and CodeQL facts (primary sources) behind the branch protection, Dependabot config and CodeQL workflow.

## Repository protection (2026-12-05)

[GitHub repository protection setup](GITHUB-REPO-PROTECTION-SETUP.md)
records the rulesets, auto-merge, Dependabot and CodeQL facts (primary sources) behind the branch protection, Dependabot config and CodeQL workflow.

## Current harness evaluation research (2026-12-01)

[Evidence-led debugging and dependency-aware agent handoffs](AGENT-HARNESS-EVALUATION.md)
checks both requested debugging articles against primary sources, distinguishes
the measured replay/trace outcomes from hypotheses, inventories remaining handoff
constraints, and proposes controlled investigation/execution and decomposition
experiments. General multiagent scheduling and executable review investigation
remain proposed, not implemented. The original research snapshot below is dated
2026-11-10; use the current code, glossary and dated follow-ups for runtime behavior.

**Project:** The Warden of the Gate (`/warden`, `.github/warden.yml`)
**Domain:** A Claude Code plugin that runs locally in batches as an AI-assisted maintainer for a GitHub repo. GitHub Actions does the non-AI bookkeeping, and posts go out under a GitHub App identity.
**Researched:** 2026-11-10
**Confidence:** MEDIUM-HIGH. Stack is HIGH; architecture, pitfalls and features are MEDIUM.

## Validation pass 2026-12-04

Scope: the eight talk and MCP notes of 2026-12-01 to 2026-12-04 (Fraser including its codebase-database section, Shrivastava, the MCP shortlist, Dodds, Cefalu and Horthy, Friedman, Jain, Kumar) checked against the PRD, its plan and trace, GLOSSARY, README and ADRs 0001 to 0030 and 0032. Doc edits only; every change below is a proposal awaiting the owner's merge.

**Checked.** Cited `file:line` references in the eight notes against `main`; every `ADR 0029` reference means the graph-lookup ADR (none still means MCP, which is ADR 0030); ADR statuses and Related links; PRD markers and the owner-question table; the ADR table in the README. ADR 0031 does not exist in any local or remote branch or in history (nothing references it), so the 0030 to 0032 gap is unexplained and left as is.

**Found and fixed in notes.**
- Kumar: `budget-exhausted` is `budget-exceeded`; `IMPL_TOOLS` is at `implement/slice.ts:50`.
- Shrivastava and MCP shortlist: Triage no longer runs tool-less (`read`, `glob`, `grep` over a snapshot, `triage/slice.ts:83`); there is no `list` tool; config and containment line numbers and the PRD section 9 [H] line (now 435) updated.
- Fraser: "the ADR 0013 pack has never been run through a model" was wrong (2 of 14 defects with it, 6 of 14 without, 2026-11-28); ADR 0022's degradation rule was paraphrased wrongly.
- Friedman: missed that Triage's proposal also carries a model-written `blastRadius`.
- README lacked ADR 0032 and the Dodds note; SUMMARY lacked Dodds.

**Applied (proposals).** ADR 0015 amendment and PRD section 3 **[F]** (author's blast radius is a claim; derived boundary reach beside it). ADR 0028 ladder A/B/C/O with no persistent store; ADR 0029 consequences (history facts only after arm C gains; persisted context keyed to a commit sha with provenance); PRD section 11 **[D]** (replay context cut at the case's base commit); CODE-INTELLIGENCE-OPTIONS section 5 scope note; PRD section 5 Retro **[J]** sentence; PRD owner-question rows for [F], [J], [D]; README ADR 0032 row.

**Rejected, with the reason recorded in the note.** A second model's blast-radius estimate from Review (another unmeasured claim); a reviewer's "narrower alternative" suggestion (no evidence of need); a closed dismissal-reason set in the PRD (names are one vendor's and untested; left as ADR 0032 question 3); GLOSSARY "Repository check" (ADR 0032 is Proposed; the GLOSSARY holds no other Proposed-only terms); ADR 0013 as the home for the history-facts rule (ADR 0029 owns revision binding); the ADR 0013 pack as a ladder arm (measured worse). Kumar and Cefalu/Horthy: "no decision change" holds, nothing in the ADRs or PRD cites a fixed cap those talks contradict.

**Unchanged and consistent.** ADR 0030 and the PRD **[M]** passages read correctly against Kumar (tool surface as configuration) and Cefalu/Horthy (no model orchestrator, no shared-notes trust). The implementation plan and trace track no proposed (**[C]**, **[M]**, ADR 0028 to 0032) items, so nothing was added there.

**Open for the owner.** Accept or amend: ADR 0015 amendment and PRD **[F]**; PRD **[J]** and **[D]**; ADR 0028 ladder; ADR 0032 and its four questions. Whether ADR 0031 was reserved for something. (Resolved 2026-12-05: ADR 0013's "60,000-character prompt limit" clamp is gone from the code; the context pack is clamped to the room left only when `--max-prompt-chars` is set, and ADR 0013 now says so.) Dodds has no saved transcript, so its timestamps cannot be re-checked here.

**Not verified.** Vendor and talk claims beyond what each note already marks unverified; the Dodds note's quotes; that `doorFor`'s boundary hits are exposed in a form a card can print without a code change.

## Executive Summary

The Warden is a state machine that has an AI worker attached. It is not an AI reviewer with some state bolted on. The comparable tools the researchers surveyed fall short in different ways:
- CodeRabbit and Copilot keep little state, or keep it inside the vendor.
- gh-aw is stateless.
- actions/stale and Prow count days, not hours, and can't tell who acted.

The Warden's value comes from three things:
- Each item's state lives on GitHub where anyone can inspect it: one state label plus one ledger comment written by the App.
- Skip decisions are made by scripts before any AI runs.
- The maintainer sees a short decision card at a human gate.

All four researchers arrive at the same rule: **AI proposes, scripts dispose.**
- Each `claude -p` session is a pure function. Packet files go in and `structured_output` JSON comes out. The session holds no write credential and decides no state.
- A deterministic runner picks the queues, computes deltas, assigns tiers and enforces caps.
- One poster is the only holder of the App write token. It validates each result and posts through a sink (GitHub, Shadow or DryRun), using an outbox so every post happens exactly once.

**Stack decision** (this settles the item PROJECT.md deferred): **TypeScript, erasable syntax only, on Node.js with `engines >=24.12` (develop on 26.x LTS), as ESM, bundled by esbuild into committed `dist/*.mjs` files with no runtime dependencies.**
- One `warden-core` library serves the local runner, the poster, setup, and the Actions JS actions (`runs.using: node24`). The ADR 0002 clocks are implemented exactly once.
- Modular Octokit plus `@octokit/auth-app` mint two down-scoped installation tokens per run, one read and one write.
- `yaml` parses config and keeps comments when editing it.
- TypeBox 1.x feeds Ajv 8 (JSON Schema 2020-12). This one source produces the published config schema, the ledger schema and the `--json-schema` result contracts.
- Testing: Vitest 5 with fake timers, fast-check, and Stryker on the clock and tier modules.
- Tooling: Biome, actionlint, zizmor, and `claude plugin validate --strict`.
- Claude Code must be >= 2.1.302. Never use `--bare` or the Agent SDK.
- Scheduling uses a launchd LaunchAgent with `StartCalendarInterval` so missed slots catch up on wake. Not `StartInterval`, not cron.

**The main risks are security and trust, not review quality:**
1. Prompt injection from fork PRs and issue text into a session that holds tools on the maintainer's machine. This is worse than it looks: without `--bare`, `claude -p` loads the owner's global hooks, MCP servers and skills that can merge.
2. Implement and Rework sessions need Bash while reading untrusted issue text.
3. Billing can silently switch to an API key through an environment variable or `apiKeyHelper` in settings.
4. Ledgers can be spoofed or corrupted.
5. A naive `lastReviewedSha..head` delta re-reviews after every rebase and reviews code merged in from base.
6. Turning stale handling on could close a wave of the ~72 old PRs at once.

The mitigations are structural:
- Prefetched packets.
- Fixed tool lists.
- Isolated settings.
- Sessions that fail closed at the `system/init` event.
- Allowlists in the poster.
- Ledgers trusted only when the App ID matches.
- Interdiff-based deltas.
- Stale clocks that start at go-live.

Nearly all of them have to land in Foundation. Seven conflicts between the researchers need owner decisions before Foundation is locked. They are collected below.

## Conflicts Needing Owner Decisions

| # | Conflict | Sources | Recommendation | Decide by |
|---|----------|---------|----------------|-----------|
| 1 | **Continuing from the author's branch vs never checking out fork code.** ADR 0002 and PRD req 18 say the next person continues from the author's branch with `Co-authored-by`. PRD req 12 forbids checking out or running fork code, and continuing means running the fork's code in tests. | FEATURES Conflicts; ARCHITECTURE "Second conflict"; PITFALLS C1 | In v1 the plugin never continues a fork branch. When a defect PR is closed as stale, its issue goes back to `ready-for-agent` with the facet label `has-prior-attempt`. Implement starts fresh from base. It may read the abandoned diff as data only, and credits the author with `Co-authored-by` (email taken from the API or the noreply form). Building on the author's actual commits needs a `continue-from-author` label applied by the maintainer, or stays a human-only action. Automatic continuation moves to v1.x. DCO/CLA checks interact with this. | Foundation (decide), Implement (build) |
| 2 | **triage-review "reused unchanged" (ADR 0001) vs read-only headless sessions with no owner prompts.** The real `~/.claude/commands/triage-review.md` (1,302 lines) writes to GitHub through `gh`. Its enhancement and feature lanes need `AskUserQuestion`. It finishes by shipping an out-of-scope PR **and merging it**, which breaks "never merges". | ARCHITECTURE Triage adapter; PITFALLS C2 | Leave the command text unchanged and wrap the invocation. Headless runs pass `--issue N --dry-run` with a read-only token, and the PreToolUse hook blocks writes. An adapter (`triage.resultAdapter: gsd-triage-review`) maps the command's artifacts to `triage-result.json`, and the poster applies the labels. Defect and needs-repro lanes run headless. Enhancement and feature lanes stop at `issue.awaiting-maintainer` and are finished interactively in `/warden gate`. The merge step in the middle of the run is skipped headless, and any PR it produces goes to the human gate. The owner must accept that "unchanged" means "the command is unchanged, the invocation is wrapped", or approve adding a small output-mode flag to the command. Spike this first. | Triage (spike before planning) |
| 3 | **actions/stale cannot implement ADR 0002.** It measures idle time from `updated_at`, so the Warden's own labels, nudges and ledger edits keep resetting it. It counts in whole days and has no way to express "whose turn" or "maintainer responded". ADR 0002's "stale.yml and the plugin share one config" can't work. | STACK (verified from action.yml); FEATURES; PITFALLS C3 | Build a custom Sweep in warden-core that runs every clock from `config.stale.*`. It computes author activity from GraphQL timelines filtered by actor ID. Remove GSD Core's `stale.yml` (28+14 days); `/warden setup` detects it and tells the owner to delete it. With `stale.enabled: false`, other adopters can keep actions/stale. ADR 0002 needs an amendment. | Foundation |
| 4 | **Intake must not use `pull_request_target`.** GitHub blocks it by default in public repos from **2026-12-02**, with brownouts on Nov 9 and Nov 16. ARCHITECTURE still lists it for intake and for the sweep's `synchronize` flip; STACK and PITFALLS forbid it. | STACK; PITFALLS C4 (contradicts ARCHITECTURE) | Use `pull_request_target` nowhere. Issues use `issues` and `issue_comment` events. New PRs get labelled, and pushes flip PRs to `needs-rereview`, from two places: the scheduled Sweep polling GraphQL (hourly or every 2h), and the runner's queue selector comparing head to `lastReviewedSha`. The owner should confirm that labels arriving within one sweep interval, rather than instantly, is acceptable. | Foundation |
| 5 | **GitHub App `[bot]` badge vs ADR 0003 "never calls itself a bot".** GitHub always shows an App author as `<slug>[bot]` with a badge, and that can't be changed. Separately, `@trek-e` in the header notifies the owner on every post. | STACK; FEATURES; PITFALLS P10 | Narrow ADR 0003 to "text the Warden writes never calls itself a bot". Pick an App slug that still reads honestly with the suffix, such as `trek-e-warden`. Word the header to own the badge: "AI-assisted review drafted by Claude under `trek-e`'s rules; trek-e is accountable." Refer to the owner in backticks, without `@`. The poster inserts the header, not the model. | Foundation (App naming), Review live (wording) |
| 6 | **Backlog buckets A–F are not defined anywhere.** The PRD, PROJECT and ADRs never define them, but the Foundation gate depends on them. | ARCHITECTURE Gaps; FEATURES | Define them in the Foundation discussion. Candidate set: A never reviewed; B reviewed, waiting on author; C waiting on maintainer; D stale candidate; E bot-authored; F blocked (CI red or merge conflicts). Add "last Sweep run" and a distinct-contributor count to the report. | Foundation (discuss-phase) |
| 7 | **Implement/Rework isolation vs the owner's choice of "configurable, default main login".** PITFALLS says Implement/Rework (Bash + untrusted issue text + `postinstall` supply-chain risk) needs Claude Code's OS sandbox or a separate macOS user, and recommends that as the default for public repos. Bash deny rules alone can be bypassed. | PITFALLS P2; STACK variant; ARCHITECTURE Gaps (OAuth under a separate user is unverified) | Keep the owner's configurable default. When `isolation: main-login` is set, Implement/Rework must run with sandboxing (filesystem and network allowlists) in throwaway worktrees. Each session excludes project and local settings via `--setting-sources`, sets `disableAllHooks`, uses `npm ci --ignore-scripts` where possible, and holds no credentials. Setup warns that public repos should use the separate-user option. The owner decides whether the sandbox is mandatory or advisory. | Foundation (runner support), Implement (blocking prerequisite) |

Smaller disagreements the roadmapper can settle during planning:
- **`bin/`:** leave it out. Skills and the runner call the bundle by absolute path, because anything in `bin/` lands on PATH in headless sessions too.
- **Triage session token:** triage needs Bash, and a session with Bash can drop `GH_TOKEN` and fall back to the keychain `gh` write token. So prefetch the issue thread and point `GH_CONFIG_DIR` at an empty directory.
- **Settings for triage:** load the command through `--plugin-dir` and an explicit command file. Don't load the user's settings. Settle this inside the conflict #2 spike.
- **Ledger encoding:** use escaped JSON with `rev` and a checksum. It stays readable when debugging.

## Key Findings

### Recommended Stack (STACK.md)
- **Node >=24.12, TypeScript 7 (type-check only), esbuild 0.28, committed `dist/`:** one codebase serves local runs and Actions, and nothing gets npm-installed at runtime.
- **GitHub access:** modular Octokit, `@octokit/auth-app` 8.3, and `create-github-app-token` v3 with the `client-id:` input. Read and write tokens are separate. The App never gets the `workflows` permission.
- **Schemas:** `yaml` 2.9, TypeBox 1.x and Ajv 8 give one source for every schema. TypeBox 1.x is MEDIUM confidence; verify it in Foundation.
- **Claude Code >= 2.1.302** runs as a spawned process with:
  - `--output-format json --json-schema`
  - `dontAsk` and `--permission-prompts none`
  - `--max-turns`
  - `--tools`
  - `--strict-mcp-config`

  Never use `--bare`, `--dangerously-skip-permissions` or the Agent SDK.
- **launchd LaunchAgent:** lives in `gui/<uid>` and uses `StartCalendarInterval` and `bootstrap`. A stable launcher sits in `${CLAUDE_PLUGIN_DATA}`. PATH is set explicitly, and batches run under `caffeinate -i`.
- **Packaging:** the marketplace and plugin share one repo, and the shipped plugin lives under `plugin/`. Use `skills/`, set an explicit `version`, run `claude plugin tag`, and keep `vX.Y.Z` plus a moving `v1` tag.

### Expected Features (FEATURES.md)
- **Table stakes:**
  - Schema-validated config with `schemaVersion`.
  - Dry-run for every task.
  - Kill switch plus `warden:hold`.
  - Exactly one state label per item, with an invariant check.
  - Whose-turn stale handling with exemptions.
  - Caps.
  - Batches that resume from GitHub state.
  - COMMENT-only reviews.
  - No re-review of an unchanged head.
  - Interdiff review.
  - AI disclosure inserted by the poster.
  - Intake template check.
  - Bounded nudges.
  - A reopen path in close messages.
  - Metrics.
  - Idempotent setup.
- **Differentiators:**
  - Finding fingerprints that persist across pushes.
  - Re-checking open findings.
  - A won't-fix that sticks.
  - A decision card of about 15 lines.
  - Rules read only from base.
  - Deterministic gates.
  - Risk tiers.
  - A verifier with a cap on findings.
  - A whose-turn stale clock.
  - Claim windows.
  - Shadow mode with agreement scoring.
  - Retro learning from maintainer comments only.
  - Merge Danger.
  - Evidence that the test failed first.
  - Rework capped at 3 rounds.
  - Running on the owner's own subscription with no API key.
- **Anti-features (do not build):**
  - Auto-merge or approve.
  - Auto-closing duplicates.
  - Real-time chat commands.
  - Learning from anyone's replies.
  - Walkthroughs.
  - Floods of nits.
  - Full re-review on every push.
  - A three-stage lifecycle.
  - Staling items that wait on the maintainer.
  - Pushing to contributor branches.
  - AI in Actions.
  - Automatically applying `approved` or `wontfix`.
  - A dashboard.
  - A merge queue.
- **Deferred:**
  - v1.x: `/warden status` digest, AI duplicate candidates, automatic branch continuation, first-contribution line.
  - v2+: non-macOS schedulers, multiple maintainers.

### Architecture Approach (ARCHITECTURE.md)
1. **warden-core** holds:
   - Config layering and migrations.
   - A state machine of canonical IDs mapped to the repo's configured labels, with a transition table that says which actor may do what.
   - The ledger codec and `LedgerStore`, with GitHub and Local backends.
   - The App client.
   - Clocks, tiers and fingerprints.
2. **Actions (intake, claim, sweep)** are JS actions that call core. Each item gets a `concurrency` group with `queue: max`. Every job checks the kill switch and has a sender-ID guard against recursion.
3. **Runner** handles:
   - Preflight checks and a lock.
   - Catch-up after sleep.
   - Queues, caps and leases.
   - One fresh `claude -p` per item and per specialist.
   - A clean stop when limits are hit.
4. **Gatherer** builds the packet from a bare mirror without checking anything out. The packet holds the effective delta, open findings at their relocated anchors, base-branch rules, CI results and the tier.
5. **Validator, Poster and Sinks:**
   - Policy checks: a label allowlist per task, COMMENT only, no mentions, secrets or external images, and findings must fall inside the delta.
   - An outbox, the voice header, and the only copy of the write token.
6. **Setup and the bucket report** involve no AI.

Key patterns:
- The ledger has sections owned by each writer, plus a lease, a re-read before each write and a check after it. GitHub has no conditional PATCH, so this is the only protection.
- Labels change by adding the new one, then removing the old one. Never replace the set with `PUT`.
- When the maintainer moves a label, that move wins.
- Specialists run as sequential sessions, with the verifier last.
- The effective delta is found by comparing per-file patch hashes against the merge base.
- A ledger is trusted only when its author is the App's numeric bot ID.

### Critical Pitfalls (PITFALLS.md)
1. **Prompt injection.** Prefetch everything. Review sessions get only `Read,Grep,Glob`, with `--disallowedTools "mcp__*"` and `--strict-mcp-config`. Isolate settings: no project or local settings, `disableAllHooks`, and `--plugin-dir` loading only the Warden. Fail closed if the `system/init` event lists unexpected tools. The poster treats every result file as hostile. Run a red-team suite in every phase.
2. **Implement/Rework attack surface.**
   - Run sandboxed or as a separate macOS user, in throwaway worktrees, with no credentials in the session and `--ignore-scripts` where possible.
   - The App has no `workflows` permission.
   - A commit-range validator checks that the failing test was committed before the fix and that no protected paths were touched.
3. **Silent API-key billing.**
   - The preflight refuses to start if `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, any cloud-provider variable, or `apiKeyHelper` appears in the environment or in any settings file.
   - It requires a claude.ai/firstParty login.
   - Pin the Claude Code version and set `DISABLE_AUTOUPDATER=1`.
   - Watch for `--bare` becoming the default for `-p`.
   - Interactive `/warden` runs the same check.
4. **Ledger integrity.**
   - Check the App ID.
   - Encode the payload with `rev` and a checksum, and compact old findings.
   - Make the ledger rebuildable from the SHA markers in the App's reviews.
   - Refuse to write a ledger newer than the writer's version, and move to `needs-human` on a parse failure.
5. **Wrong delta and race between review and post.**
   - Review the interdiff, not the commit range.
   - Skip when the PR-diff hash is unchanged, which also covers rebases.
   - Post against the SHA that was reviewed (`commit_id`) and validate inline positions.
6. **Stale clocks closing a wave of PRs at go-live.**
   - Start the clocks at go-live and cap closes per day.
   - Exempt PRs the App authored.
   - Add a pinned "how Warden works" issue and a distinct-contributor metric.
7. **Headless stalls and shared limits.**
   - Set `--max-turns` per task and a wall-clock limit (SIGINT, then SIGTERM).
   - Classify every result subtype.
   - Stop the whole batch on a rate-limit or auth error.
   - `-p` shares the limits of interactive use, and that policy changed twice in 2026.

### External validation: Tan, "All Code Is Slop (Except Mine)" (Nov 2026)

Lauren Tan (poteto), Principal Engineer on SpaceXSI's Grok Bot team, published the strongest public articulation of how trust in agent-written code is actually built. Full analysis: [TALK-SLOP.md](TALK-SLOP.md); the operational framework derived from it: [FRAMEWORK-CORRECTIONS.md](FRAMEWORK-CORRECTIONS.md).

- **The trust pyramid:** code itself (API design, architecture) and static checks (lint, types, tests) are the deterministic layers that "force agents to do the right thing by default"; verification (runtime + formal) supplies evidence about behavior and intent; prose (rules, skills, AGENTS.md) is the weakest layer, reserved for judgment. This validates Warden's ordering of deterministic gates before AI review.
- **The correction principle:** every time an agent is corrected, the correction becomes a deterministic check — or the problem is eliminated categorically through better design. Before adding an instruction, ask if it can become a check; before adding a check, ask if better design removes the invalid choice. This is now Retro's decision procedure (design > lint > verification > prose).
- **Comments are not enforceable:** agents use comments to justify workarounds, and the next agent copies the workaround as if it were established (Cursor's timer spread). Grok Bot bans 99% of comments; the replacement is lint rules whose error messages point at the root-cause fix. New pitfall P11 (PITFALLS.md) and a comment-restrictive policy for Implement/Rework prompts.
- **The codebase is the agent's largest input:** workarounds, anti-patterns and deprecated code are weeds that agents copy. Warden's own bot PRs must not plant them; the repo lint (including Retro-added rules) runs in preflight, and a v1.x "garden" report tracks old pattern instances.
- **Verification eats the token budget:** ~70% of daily tokens go to verification (Tan and a peer she cites). The verifier pass deserves the bulk of review session budget; decision cards should carry verification evidence (failing-first red run, test output).
- **Foundations before factories:** "if your inner coding loop produces slop, then automating that loop just produces more slop." Tan's team ships 11,000 PRs/month at a ~0.5% revert rate and automerges fuzz fixes — an end state that rests on months of inner-loop investment. Warden v1 keeps the human merge gate for everything; the framework adds a config-driven "trust dial" (per-tier gate depth) as a v2+ consideration.

### External validation: Hughes (2010), Lloyd (Nov 9, 2026), Kotyal (Nov 11, 2026)

Three more sources researched 2026-11-14, each read in full (book sections / transcripts). Full analyses: [BOOK-SE-BEST-PRACTICES.md](BOOK-SE-BEST-PRACTICES.md), [TALK-FACTORY.md](TALK-FACTORY.md), [TALK-SPEC-BUGS.md](TALK-SPEC-BUGS.md).

**Hughes, *Software Engineering Best Practices* (McGraw-Hill 2010)** — the quantitative backbone for the correction ladder, from ~13,000 measured projects:
- **The ladder's ordering is measured, not intuited:** static analysis removes ~87% of coding defects and code inspections average >65% (up to 88%) — roughly twice the efficiency of testing (<35% per form, cumulative seldom >80%). "Testing, by itself, is insufficient to achieve professional levels of quality" (p. 618). Both are top-7 best practices in his 200-item ranking; **manual testing is *neutral*** (0.17) — automation is what counts.
- **"Quality leads and productivity follows":** finding/fixing bugs is the most expensive activity; improving productivity without quality first "is ineffective" (p. 7). The economic citation for spending review budget on gates and verification, not raw throughput.
- **Metrics malpractice:** LOC and cost-per-defect are ranked *unsafe* (−4.5 / −2.83) and "close to being professional malpractice" — they distort data so badly they *make quality worse* (Table 9-19). The "100× post-release fix cost" is debunked as an artifact of the broken metric (p. 18). Warden's reports must never use them (new Pitfall 12).
- **Bad fixes:** ~7% of defect repairs inject new defects; tertiary bad fixes exist (p. 614) — empirical backing for the 3-round rework cap and post-repair preflight.
- **Renovation / garden:** "structural decay always occurs" (p. 14); leaving error-prone modules in place is a *worst practice* (−6.83). Industrial precedent for the v1.x garden report.
- **Specs rot:** "the original requirements and specifications usually lag" — business rules must be mined from code (p. 14). Supports spec-verification and REVIEW.md drift detection.

**Lloyd, "How to Build a Software Factory That Improves Itself" (Warp, Nov 9)** — the self-improving loop at team scale:
- **The loop:** store every agent run → LLM-as-judge scores ("online evals") → agents aggregate failure modes into patterns → **PRs to the factory definition** (example: "read matching repository skills before implementing — failed 37 times → fix via PR"). Validates Warden's Retro and adds two inputs it lacks: **Warden's own session traces** and **LLM-judged run scores** (v1.x; the human gate stays — Lloyd admits he hasn't added human grading).
- **Factory defined in code, versioned** (workflows, skills, MCPs, run locations) → testable and updatable by agents. Validates ADR 0005 config-as-code: `warden.yml` + skills + prompts *are* the factory definition.
- **Measurement first on your own data:** public benchmarks untrustworthy; replay past tasks against model configs → cost-vs-quality graph (93% @ $2 vs 95% @ 3×) → model routing. Warden analog (v1.x): benchmark replay of past tasks.
- **Honest contrast:** Lloyd's factory is cloud-sandboxed (a compromised local agent "takes over the user"; per-user MCPs un-auditable). Warden is deliberately local (ADR 0004 cost) — and Lloyd concedes his platform "is just overkill for an individual… you're probably gonna want to use your Claude Code subscription." Warden answers the security half with sandbox/isolation (Pitfall 2) and the audit half with stored traces + ledger, locally.

**Kotyal, "Your Spec Has Bugs. Catch Them Before Your Agent Codes." (AWS, Nov 11)** — spec verification as a pre-Implement gate:
- **The problem:** specs handed to coding agents contain contradictions and gaps; unclear prompts drop accuracy 20–40%, "60–90% of valid code is still wrong after it writes it", ~2× regressions on deploy (his cited stats). Example: "place the order as a backorder" + "no order shall be placed as a backorder" — each rule reads fine alone; together they can't both hold.
- **The process (Kiro specification analyzer):** LLM refines wording → formalize English to SMT formulas → SAT/SMT solver (valid/invalid) → on ambiguity, re-iterate; sample translations 7–10× and cluster by logical equivalence → accept / ask the human to disambiguate ("remove the record": delete vs hide) / **abstain from implementing**.
- **The division of labor:** "there is no oracle for specification correctness other than the user… The LLM translates, the solver checks and the human decides." Same philosophy as "AI proposes, scripts dispose" + human gate. Matches Hughes: requirements defects are the one class only pre-code checking can catch (testing never finds them).
- **For Warden:** new Pitfall 13 (spec contradictions flow into bot PRs). v1 minimal version = Implement prompt requires a *stated interpretation* of ambiguous rules; disagreement → open finding for the gate, never a silent guess. v1.x = formal check (SMT/solver) of the issue spec before Implement.

### External check: Pocock walkthrough and `software-factory` skill (Nov 18, 2026)

Matt Pocock's ~70-minute end-to-end build with his own skills, plus the primary skill sources (`retro`, `pr`, `triage`, `implement-spec`, in-progress `software-factory`). Full analysis and the assumption table: [TALK-POCOCK-WALKTHROUGH.md](TALK-POCOCK-WALKTHROUGH.md). Self-reported single-user demo: **workflow evidence, not outcome evidence**.

- **Strengthened:** Retro as the human-review-to-automated-check loop (all 12 review comments shared one root cause; the repo already violated the rule thousands of times); comments as workaround licences (Pitfall 11; measured 12% of repo vs ~20% of the new feature); bounded one-ticket sessions with fresh context; decision-space reduction before AFK work; shadow-first, throttled, human-reviewed rollout ("start slow") and the per-task checklist (trigger, effects, next trigger, human re-entry, duplicate-run guard).
- **New to our docs (proposed, not applied):** a **ratchet** concept for rules the repo already violates; a recorded **reversibility (one-way/two-way door)** input to the merge gates; a **reviewable-diff-size cap** with a "split first" outcome; "prototypes are references, never pasted code" for Implement; "file an issue against the factory's own prompts/config" as a Retro output.
- **Not adopted:** merge-then-review, parallel implementers and auto-merge; they rest on a single-user repo and a frontier model.
- **Do not copy his token thresholds** (his own view is that the smart/dumb-zone line is moving); measure per local model.

### External check: Hedin, "What it takes to set intelligence free" (Lovable, Nov 2026)

Infrastructure talk on long-running agents, read in full 2026-11-19. Full analysis and the implication table: [TALK-LOVABLE.md](TALK-LOVABLE.md). Scale and speed numbers are self-reported product claims.

- **Strengthened:** the serialized single-writer choice. Lovable's elaborate multi-agent framework made the product worse and they retreated to a simple system (corroborated by Lovable's own Nov 2026 engineering post).
- **Worth adopting small:** an append-only, replayable per-item event log (prompt rendered from the log) with stateless workers, for crash recovery, shadow-mode audit and per-model compaction; maintainer comments queued as events at safe points.
- **Not adopted:** VM checkpoint/fork, parallel forked agents, unbounded 10-hour runs, and the premise that users need not read the code.

### External check: Ronacher, "Build the Workshop Before the Software Factory" (Earendil, Nov 2026)

Opinion talk on human attention, durable agents and code-mode plus classifier workflows, read in full 2026-11-22. Full analysis, claim mapping and verification table: [TALK-RONACHER-WORKSHOP.md](TALK-RONACHER-WORKSHOP.md). All figures (run length, prompts per day, project counts) are the speaker's own unverified data.

- **Strengthened:** short decision artifacts before human review (cards); completion is weak evidence, so evidence gates stay (Warden's own replay: 89% accepted vs 80% false findings); external-system throttling.
- **Worth a small look:** an evidence-based wall cap (measured 10 to 63 minute cases vs a 1800 s default); a "not verified" line on cards; telling triage not to trust diagnoses inside an issue (first-party Earendil essay); a decision on behaviour when the owner stops attending.
- **Not adopted:** hosted flex-scheduling and sandbox suspension, a second classifier model picked by the agent, code mode with write effects. Each conflicts with the loopback-only provider, the owner's model rule, or "AI proposes, scripts dispose". Cloudflare origin of code mode and Earendil's Pi were checked at first-party pages; the tar post he mentions and the captioned model names could not be identified.


### External check: Pocock with Ronacher and Zechner, "Writing code that doesn't suck with the creators of Pi" (live stream, Nov 2026)

Unscripted conversation with Pi's maintainers, read in full 2026-11-26. Full analysis, claim mapping and verification table: [TALK-PI-CREATORS-LIVE.md](TALK-PI-CREATORS-LIVE.md). Nearly every claim is the speakers' own practice; each is marked speaker only or checked.

- **Strengthened:** executor evidence (reproduced, failing test, passing fix) as the basis for trust; agent-written checks are not evidence; features need an approved contract; stop controls and closure caps so doing nothing never makes things worse; pacing factory output to human review (Yegge's AI Engineer CODE talk, checked).
- **Proposed:** attention classes so the maintainer keeps reading the code they choose, with a read-after digest ([ADR 0020](../adr/0020-review-attention-and-maintainer-understanding.md)); an opt-in cross-family review panel with bounded rounds, supported by PoLL (Verga et al. 2024) and correlated-error research (Kim et al. 2025) ([ADR 0021](../adr/0021-cross-family-review-panel.md)); a model new to the pool starts with auto-merge paused ([ADR 0022](../adr/0022-new-model-starts-paused.md)); stored facts carry when they were measured; a Review finding for complexity beyond the request.
- **Evidence mixed:** the claim that models add defensive code everywhere. One study finds higher complexity; two find AI code shorter and lacking defensive checks. Verbosity and unused constructs are better supported. Warden measures rather than assumes.
- **Not adopted:** exploring ten design variants (speaker's method only).

### External check: Horthy, "12 Rules for a Software Factory That Doesn't Ship Slop" (Factory, Nov 2026)

Keynote on forward/back pressure and an anti-slop manifesto, read in full 2026-11-23. Full analysis, claim mapping, verification table and proposed (not applied) PRD/ADR updates: [TALK-HORTHY-12-RULES.md](TALK-HORTHY-12-RULES.md). Most figures (SlopCodeBench 15%/16.3%, "30% of PRs merging without review", 40,000 installs, 100ish rules) could not be traced to a primary source and are the speaker's unverified claims.

- **Strengthened:** human-gated, evidence-gated design; lint and static checks as back pressure (already in the PRD ladder); the review-cost asymmetry as a reason to watch reviewer output volume.
- **Worth a small look (owner decisions):** whether nits block by default (13 of 18 clean-dev findings were real extras, mostly nits); one sentence making model-drafted text untrusted context for later sessions.
- **Not adopted:** his benchmark figures as thresholds, HTML cards, feature-flag tooling, any PRD edit for the manifesto.

### External check: Dill, "How to scale intent, quality, and artistry with AI" (Stripe, Sep 2026)

Design-leadership keynote on "zombie UI" (generic AI output nobody owned), read in full 2026-11-24. Full analysis, claim mapping, verification table and proposed (not applied) PRD/ADR updates: [TALK-DILL-ZOMBIE-UI.md](TALK-DILL-ZOMBIE-UI.md). It is about product and brand design, so every Warden mapping is an analogy; its Stripe examples are self-reported.

- **Strengthened:** encode standards into the means of production rather than loose docs (task contracts, prefetched inputs, static-first ladder); rules are necessary, not sufficient; done is not good; one quality bar whether or not AI made the work; Warden's deliberate pre-build filter (approved scope, one open implementation PR).
- **Worth a small look (owner decisions):** a weaker second source for the open erosion question on PR #42, widened to coherence across factory merges in Retro; later, a maintainer sample of auto-merged work once auto-merge has live data.
- **Not adopted:** anything on brand, taste or artistry; thresholds from the talk's anecdotes. The Christopher Alexander quote was not found on Wikiquote.

### External check: Sumner, "How to Ship Millions of Lines of Agent-Written Code" (Anthropic/Bun, Nov 2026)

Talk on shipping Bun's agent-written ahead-of-time compiler, read in full 2026-11-25. Full analysis, claim list, verification table and the proposed changes applied as **[S]** text: [TALK-SUMNER-AGENT-WRITTEN-CODE.md](TALK-SUMNER-AGENT-WRITTEN-CODE.md). The methods match Bun's published docs and Rust-rewrite blog; every result figure (4x memory, 2x startup, five rewrites, 140 agents) is self-reported.

- **Strengthened:** tests the agent could not touch are the trustworthy evidence (supports PR #47's frozen tests and its narrow answer on CI fixes changing tests); checks must be shown to catch things (supports mutation testing); protected verification controls; measure erosion and coherence over time.
- **Decided 2026-11-26:** always show which tests predate the change; block auto-merge when a PR edits or deletes one, or when a refactor or bug fix has no older test covering the changed code (ADR 0017). Review reports special-casing (gamed tests), with a matching replay case. Opt-in differential checks for behavior-preserving work, off by default, where generators count only if they catch a planted defect. No planning Markdown in factory PRs unless the issue asks. New feature tests go in as new cases in the existing suite for the unit, with new test files only for new units. A rule a model cites to skip work must resolve to real ORDERS, config or spec text. A model past its scorecard limit loses auto-merge until the maintainer clears it after replay passes.
- **Decided 2026-11-27 (ADR 0017, ADR 0018):** a weighted, robust scorecard (median and MAD baselines, p-chart and EWMA limits over long and short windows, explicit weights, a composite that never gates), replacing a plain run-over-run comparison at the owner's direction, with safety metrics weighted above throughput by default; per-model replay sets; an added test that kills no new mutant is shown on the card only, not as a finding.
- **Proposed (owner decisions, ADR 0018):** model estimates treated as claims; abstentions revisited in Retro.
- **Follow-up research 2026-11-26:** feature-test placement (decided, above) rests on Software Engineering at Google ch. 12, Beck and Shi et al., FSE 2014; measuring redundancy by mutants killed was decided 2026-11-27 (card only). Scorecard sources: NIST/SEMATECH robust statistics and control charts, the Google SRE Workbook's multiwindow alerting, and the OECD/JRC composite-indicator handbook. A model scorecard of per-model replay regression and capability sets with confidence intervals, plus live override, dismissal and abstention rates on p-chart control limits; decided 2026-11-26 that a rate past its limit also pauses auto-merge for that model (Anthropic agent-eval and eval-statistics guidance; NIST/SEMATECH; Google code-review ML).
- **Not adopted:** 140 parallel agents and batch writing (one implementation PR at a time); long-lived subagents (conflicts with fresh bounded sessions); rewrite over refactor; "try harder" nudging; the performance figures as targets. Counterpoint kept: Bun's Rust rewrite still had 19 post-merge regressions, so pre-existing tests are strong evidence, not complete evidence.

### External check: Fraser, "The New Job of the Data Team Is Providing Context to AI" (Fivetran, AI Engineer Code Summit, Nov 2026)

Talk on giving analytics agents a maintained map of the warehouse (an `AGENTS` schema) instead of open exploration or a pile of MCP connections, read in full 2026-12-01. Full analysis, claim list and verification table: [TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md](TALK-FRASER-DATA-TEAM-CONTEXT-FOR-AI.md). It is about data analytics, not code review or triage, and the speaker sells the layers he recommends; the talk reports no accuracy numbers.

- **Strengthened:** context is the lever (supports the owner's view after the 2026-11-28 baseline; the ADR 0013 pack itself measured worse than none the next day, so the talk is weak support for it); keep definitions in code; evals with known answers in CI (Warden's replay is stronger); new context starts inactive until it passes an eval (DoorDash's design, matching ADR 0022 and the Retro rule PRs).
- **Verified:** the Fivetran and dbt Labs merger (closed 2026-06-01) and the Agents Schema spec and repo; DoorDash, Ramp, OpenAI and Anthropic each published a data-agent post, all self-reported. The claim that these agents use only the BI data stack is oversimplified (Ramp adds domain docs and value-inspection tools, OpenAI adds Slack, Docs and Notion plus memory, Kai is a general knowledge platform). "MCP over source systems fails" and "works better the smarter the model" are unverified.
- **Proposed (owner decision, ADR 0028):** replay Triage with and without a Warden-built orientation block (repository layout, README headings, paths of `AGENTS.md`, `CLAUDE.md`, `REVIEW.md`); kept only if it moves the numbers. No PRD change.
- **Codebase database question (owner, 2026-12-01):** not worth building now. Evidence for graph context is on localisation and patch writing, not triage or review accuracy; a persistent store adds staleness, a stored prompt-injection channel and footprint. Applied 2026-12-04 as proposals: an A/B/C/O replay ladder in ADR 0028 (no store), a history-facts and commit-sha rule in ADR 0029, a replay date-cut rule in PRD section 11 **[D]**, and a scope note in CODE-INTELLIGENCE-OPTIONS section 5.
- **Not adopted:** a context catalog or metadata store, the `AGENTS` schema (no warehouse), vector search over past issues, "put the model in charge" (conflicts with bounded sessions), any figure from the talk as a target.

### External check: Shrivastava, "Scaling Enterprise AI: Platform Challenges Beyond MCP" (Netflix, AI Engineer Code Summit, Nov 2026)

Talk on what goes wrong when many MCP connectors feed one assistant (two connectors, two right answers, no owner), read in full 2026-12-01. Full analysis, claim list and verification table: [TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md](TALK-SHRIVASTAVA-PLATFORM-CHALLENGES-BEYOND-MCP.md). It is an internal-assistant field report with no measurements. The MCP candidates it prompted are in [MCP-CANDIDATES-FOR-WARDEN.md](MCP-CANDIDATES-FOR-WARDEN.md).

- **Strengthened:** Warden's tool-less or read-only sessions and replay-gated configuration changes; evidence labels (ADR 0013's tiers) rather than crowning one source; read, reversible and irreversible actions mapped to tiered autonomy.
- **Verified:** speaker, venue and slot; the two viewership figures are Netflix's own and measure different things (12.4M average minute audience across the card, nearly 17M peak for the fight). The speaker misdates the event (16 May, not 19 May). The 10,000-employee figure and the internal connector story are unverified.
- **Gap found:** the configuration a qualification covers (PRD §9 [H]) and a verdict's provenance do not record the tool surface. Proposed (owner decision, ADR 0030, PRD [M]): record it, trust only Warden's own read-only classification (the MCP specification says annotations are untrusted), and let an MCP server join or leave only by replay with an overlap check.
- **MCP shortlist (evaluation only, nothing adopted):** ranked gsd-atlas, CodeGraph, CodeGraphContext, ast-grep, mcp-language-server, GitHub MCP (read-only); rejected or held: Memtrace, Context7, Semgrep MCP, SonarQube MCP, Serena and five reference servers. Intake, Claim and Sweep are deterministic, so no server serves them.
- **Not adopted:** RBAC-first, the "intuition" judge, continue-on-assumption for long-running agents, an enterprise rollout playbook, any figure from the talk as a target.

### External check: Cefalu and Horthy, "Stop Prompting, Start Delegating" (Factory, AI Engineer Code Summit, Nov 2026)

Product workshop on Factory's Work Streams (a model orchestrator fanning work out to long-lived agents, a shared folder and automations), read in full 2026-12-04. Full analysis, claim list and verification table: [TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md](TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md). It is the opposite design bet to Warden's, from the vendor; every number is an anecdote.

- **Strengthened (no text change):** the one-open-factory-PR cap (their first version made unmerged drafts, the demo stream limits itself to two open PRs after review bots thrashed, and 37 PRs in a morning "will not scale"); static rules before prose in Retro; AI review "necessary, not sufficient"; worktrees are not isolation.
- **Verified:** venue, slot and speakers; the product, its shared folder and automations in Factory's docs; the `useEffect` ban and the "lint first" practice; the RPI skill. **Corrected:** Missions' public launch was 26 February (internal from mid-January); the "Oxlint rules repo" is Factory-AI/eslint-plugin, an ESLint plugin that says not to import it; "Dylan McElroy" is probably Dillon Mulroy, whose employer is not confirmed.
- **Not adopted:** a model orchestrator and High-autonomy default, shared notes that sessions write and trust (PRD §3 [R]), orchestrator-made automations (no hidden AI daemon), unattended skill updates (ADR 0022), parallel fan-out, "less prescriptive" goals for features (ADR 0014, 0015).
- **No PRD or ADR change.** Nothing in the talk changes a decision.

### External check: Friedman, "Should This Merge?" (Qodo, Dec 2026)

Talk on automating merge decisions with a separate, model-rated merge-risk estimate (blast radius, behavioral complexity, potential damage) and three approval lanes, read in full 2026-12-04. Full analysis, claim list and verification table: [TALK-FRIEDMAN-SHOULD-THIS-MERGE.md](TALK-FRIEDMAN-SHOULD-THIS-MERGE.md). The speaker sells the product; mostly confirms ADR 0008/0015; one gap, the author's self-reported blast radius (proposed amendment to ADR 0015 and PRD section 3 **[F]**, applied 2026-12-04 as a proposal: labelled as a claim, with Warden's own derived boundary reach beside it, neither setting a gate).

### External check: Jain, "Fighting Slop" (Aviator, AI Engineer Code Summit, Nov 2026)

Talk on replacing diff reading with intent, evidence, decisions and owned rules, read in full 2026-12-04. Full analysis and verification table: [TALK-JAIN-FIGHTING-SLOP.md](TALK-JAIN-FIGHTING-SLOP.md); transcript: [sources/jain-fighting-slop-transcript.md](sources/jain-fighting-slop-transcript.md). Mostly confirms ADR 0015/0020/0021/0028; adds one proposal, [ADR 0032](../adr/0032-repeated-review-comments-become-owned-checks.md) (recurring maintainer comments become owned repo checks, promoted by replay agreement). Outcome numbers are self-reported by a vendor. One Retro sentence (PRD section 5 **[J]**) added 2026-12-04 as a proposal; the closed dismissal-reason set stays an owner question in ADR 0032.

### External check: Kumar, "Build a Coding Agent Harness From an Empty Loop" (IBM, AI Engineer Code Summit, Nov 2026)

Workshop on building a coding-agent harness from an empty loop (tools, caps and gates, caching and compaction, fresh-context phases, a model swap, build versus buy), read in full 2026-12-04. Full analysis, claim list and verification table: [TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md](TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md). Introductory build-along, no coding-task evaluation; its headline 29% to 85% phases figure is a forecast per the speaker's own blog, and the workshop abstract's verification and secrets layers are not in the recording. No ADR or PRD change.

### External check: Kephart, "Build Your Own Agent Harness with eve and Vercel" (AI Engineer, Vercel, Dec 2026)

Talk on taking a local agent to a company-wide one with Vercel's eve framework, read 2026-12-08 from auto-captions (capped, last part unread; slides and demo not seen) and checked against the eve 1.0 announcement and the eve documentation. Full analysis and verification table: [TALK-KEPHART-BUILD-YOUR-OWN-AGENT-HARNESS-EVE.md](TALK-KEPHART-BUILD-YOUR-OWN-AGENT-HARNESS-EVE.md). Corroborates ADR 0030 and ADR 0034 (capability joins by evals; approval and credentials outside the model). Two additions: the documented eve skill design as evidence for the open skill mechanism ([issue 293](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/293)) in ADR 0034, and a per-case record of skills loaded and tools called in ADR 0030. His tool-count and skill-description anecdotes have no data and are not recorded as fact. No PRD change.

### External check: Lawrence (Apple), "What has changed?", Agentic coding practice Episode 1 (Apple Developer, 2026)

Seated conversation on agentic coding in Xcode, read in full 2026-12-08 from the transcript (Exa reader; slides and screen not seen) and checked against Apple's Xcode documentation and 26.3 release notes. Full analysis and verification table: [TALK-LAWRENCE-APPLE-AGENTIC-CODING-PRACTICE-EPISODE-1.md](TALK-LAWRENCE-APPLE-AGENTIC-CODING-PRACTICE-EPISODE-1.md). Verified: Xcode accepts agents, MCP servers, skills and plug-ins, exposes its own tools by MCP, and has a permissions system. Corroborates [ADR 0034](../adr/0034-every-ai-function-gets-the-tools-it-needs.md); adds one evidence bullet to it (a second documented skill shape for [issue 293](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/293)). Git-history, change-size and "skip the chatter" remarks are the speaker's opinion with no data; the hallucination-as-feature advice and live-IDE workflow do not fit unattended, measured sessions. No PRD change.

### External check: Mahdid, "Agent Shapes: From Long-Horizon to Open-Ended" (AI Engineer, Dec 2026)

Survey talk on eight agent "shapes" and the failures that remain (cheating, giving up, unchecked work), read in full 2026-12-05 from auto-captions; no transcript copy is saved. Full analysis, claim list and verification table: [TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md](TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md). The cited papers and vendor pages check out except where noted (the Stanford "95%" figure is a stress test with an induced evidence gap; the "27%" compaction saving was not found); all field cases are self-reported. One proposed addition to [ADR 0018](../adr/0018-measured-not-estimated.md) and PRD section 11 **[Y]** (late outcomes belong to the merge cohort).

### External check: Dodds, "Closing the Agentic Loop" (AI Engineer, Dec 2026)

Talk on autonomy as an earned ladder (good PR, independent verification, blast-radius limits) with a deterministic ship loop, read 2026-12-04 from the caption panel; no transcript copy is saved. Full note: [TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md](TALK-DODDS-CLOSING-THE-AGENTIC-LOOP.md). Operational numbers are self-reported. Matches ADR 0008, 0012 and 0015 as written; the only unwritten candidate (tested restore or rollback for one-way data operations) rests on one unverified anecdote. No decision changes; three proposed follow-ups were added to ADRs 0008, 0016 and 0019.

### External check: Dey, "Judgement Is the Last Job" (Google DeepMind, AI Engineer Code Summit, Nov 2026)

Product-design talk on Antigravity (scale with model intelligence, revisit assumptions that stronger models make obsolete, extensibility, human judgement about what is worth making), read in full 2026-12-05 from the video's captions with times. Full analysis, claim list and verification table: [TALK-DEY-JUDGEMENT-IS-THE-LAST-JOB.md](TALK-DEY-JUDGEMENT-IS-THE-LAST-JOB.md). **Verified** (Google's Antigravity docs): `/swarm` (coordinator, workers, verifier, in preview) and plugins exist; the venue and slot (conference listing). **Unverified claim by the speaker:** the swarm began as a plugin, 100,000 internal users, the YouTube, decoder and memory results, and that a relaxed, agent-decided orchestration is better. Confirms ADR 0015, ADR 0020 and PRD section 3 on human decisions, and ADR 0022 and 0018 on re-measuring after a model change; its coordinator-judges-workers pattern is what ADR 0008 and PRD line 236 rule out. **No ADR or PRD change proposed;** one optional owner question (after a requalification, replay with one scaffold removed). The talk has no mechanism and no measurements.

### Beads and Dolt graph question (owner, 2026-12-04)

Read at source 2026-12-04 (HIGH for what they are; LOW for any benefit to Warden; nothing installed or run). Beads is an agent task tracker on embedded or server Dolt, not a code graph. Ledger use contradicts ADR 0012's inbox, the contents-write ceiling and the no-competing-ledger rule: no. Decision and replay data: not now. Codebase graph: no, ride the ADR 0029 arms first. Owner-side tooling: optional one-week stealth trial. No ADR. Full note: [BEADS-DOLT-GRAPH-FOR-WARDEN.md](BEADS-DOLT-GRAPH-FOR-WARDEN.md).

### Qwen4 interaction profile (owner, 2026-12-04)

Researched 2026-12-04. Qwen4-35B-A3B on mlx-serve: template and effort levels, tool format, server-supported grammar json_schema (unused by Warden), sampling parity; no per-model profile exists in the repo. No inference was run for this note. [QWEN4-INTERACTION-PROFILE.md](QWEN4-INTERACTION-PROFILE.md); [ADR 0033](../adr/0033-per-model-interaction-profile.md) (Proposed).
Researched 2026-12-05. Direct-API harness vs the OpenCode path for mlx-serve, LiteLLM and Foundry (Kubernetes/Compose portability): the evidence does not favour a rewrite for quality; real harness costs are observability, structured-output plumbing and loopback-only assumptions; a Linux sandbox is needed under every option. [RUST-DIRECT-API-HARNESS-COMPARISON.md](RUST-DIRECT-API-HARNESS-COMPARISON.md) (Proposed, comparison only).

### Qwen4 baseline replay (WP-9 step 1, 2026-12-05)

Measured 2026-12-05. Full 64-case replay on Qwen4-35B-A3B (OpenCode 2.4.1, default effort, prompt-only, lookup clone): blocking-finding agreement 28 of 79 (35.4%), triage agreement 17 of 32 (53.1%), 10 of 14 known defects found, 28 of 75 findings agreed, 64 of 64 accepted, wall time 16380 s; not qualified, one run on a previously seen set. Finish reasons and the applied effort were not recorded. [QWEN4-BASELINE-REPLAY-2026-12-05.md](QWEN4-BASELINE-REPLAY-2026-12-05.md)

### External check: AI software factories, claims versus evidence (research run, Nov 2026)

Multi-source research on agent PR pipelines, AI review and "dark factories", with claims checked by three verifiers each, then compared with the PRD and source on 2026-11-24. Full analysis and proposed (not applied) changes: [FACTORY-CLAIMS-VS-EVIDENCE.md](FACTORY-CLAIMS-VS-EVIDENCE.md). Most evidence is 2026 preprints on one dataset; vendor throughput figures are self-reported and unnormalized.

- **Strengthened:** merge rate is a poor success measure (reverts and follow-up fixes matter); bounded retry loops; evidence from a trusted executor rather than green CI; the Rule of Two split between a tokenless model session and the credentialed writer.
- **Worth a look (owner decisions):** agent instruction files (`AGENTS.md`, `CLAUDE.md`, `.opencode/`) were not mandatory human-gate paths in `config/policy.ts` (added 2026-11-27 at the owner's word); the CI-fix push needs a planted-instruction-file test; adversarial replay should cover every pool member that can decide a contributor merge (corrected after owner review: the pool is not only small local models); the confidence-drop option conflicts with §3 unless calibrated; reproducer and fix come from one session; late findings on unchanged code; re-running the replay gate on model or harness changes.
- **Not adopted:** vendor figures as targets; any PRD edit before the owner rules.

### Decision models (Jev) as a front-end router (Nov 2026)

Researched 2026-11-25 at the owner's request. Full analysis, hosting routes and adoption steps: [DECISION-MODEL-ROUTER.md](DECISION-MODEL-ROUTER.md). Proposed (post-MVP) as [ADR 0019](../adr/0019-decision-model-router.md); the PRD and existing ADRs are not changed.

- **Holds:** one-pass decision models match strong judges where the verdict can be read off the text and are fast and calibrated enough to route; a pre-set confidence threshold with escalation matched GPT-6 on preference judging at 41% of its fee.
- **Limits that matter for review:** 13-28 points behind on code, math and logic; swayed by polished wrong answers and, for most models, by injected notes; cannot combine several records or notice a stale summary, and confidence does not flag it.
- **Proposed (owner decisions):** a router for PR kind, review depth and tier, reviewer selection, reply intent for clocks and finding order, using standard Chat Completions logprobs; never approve, block, merge, skip review or drop findings.
- **Not adopted:** hosted TypeSafe Jev or non-standard decision APIs; any use of a router score as merge authority.

### Model connections: provider-neutral endpoints, MVP on mlx-serve (Nov 2026)

Researched 2026-11-24 at the owner's request after mlx-serve (mlxserve.com) replaced LM Studio on the maintainer's Mac. Full analysis, per-server support matrix, mlx-serve gap table, proposed file-by-file changes and owner decisions: [MODEL-CONNECTIONS.md](MODEL-CONNECTIONS.md). Nothing in the PRD, ADRs or code is changed.

- **Confirmed:** the owner's claim holds. Ollama (0.14.0+), LM Studio (0.4.1+), llama.cpp, vLLM, SGLang, self-hosted NIM and mlx-serve all serve both OpenAI-compatible chat completions and Anthropic `/v1/messages`; `mlx_lm.server` and NVIDIA's hosted API document only the OpenAI side. Every Anthropic layer is a translated subset, so Messages, tools and structured output must be probed per endpoint.
- **Breaks today on mlx-serve:** the default port (11234, not 1235), the LM Studio-only `/api/v0` context lookup (it silently falls back to 131072 and turns the window guard off), and the idea that a loopback URL means inference stayed on the Mac (mlx-serve `@peer`/`@provider` models, like LM Link and Ollama cloud, proxy off-box behind localhost).
- **Owner rulings (2026-11-24):** endpoints design approved; follow the official OpenAI and Anthropic specs as written rather than each server's extras, so the context window becomes a required endpoint value (the OpenAI spec defines none; Anthropic's Models API has `max_input_tokens`) and preflight becomes a spec-conformance check.
- **Proposed (owner decisions):** a `runtime.endpoints` registry (API style, base URL, key env var, exact model id, limits, capabilities, tier) rendered into OpenCode; "approved endpoints only" with named tiers in place of "local-only"; verdict provenance naming the tier and model; a fuller preflight probe; a new ADR that partly supersedes 0004 and 0007.

### External check: Spector, "Stop Reviewing AI's Code. Review Its Tests" (Medium, Nov 2026)

Article supplied by the owner on 2026-11-25; every cited claim traced to its primary source in three research tracks, then held against the PRD, ADRs and source. Full analysis, claim table and owner questions: [TESTS-OVER-CODE-REVIEW.md](TESTS-OVER-CODE-REVIEW.md). Unlike the other external checks, the owner asked for PRD and ADR changes: they are **proposed** as PRD **[T]** text and ADRs 0014-0016.

- **Holds:** line-by-line review is a weak bug filter and does not scale with AI volume (arXiv 2607.01904: PRs 3.1x, reviewers 1.5x, substantive review 39% to 21%); a second model is not an independent reviewer (correlated errors, ICML 2025); agents cheat on tests they can touch (ImpossibleBench, EvilGenie); coverage is a poor proxy (mutation score is the better one).
- **Misstated in the article:** the self-correction blind spot figure (14 models of 5 families, a relative score on math); EvilGenie's test-file edits (only Gemini CLI did that); "100% coverage, 4% caught" (one example); the ICSE 2022 checklist (the security instruction did the work).
- **Already in Warden:** trusted executor evidence, fail-before/pass-after, weakening detection, static-first ladder, approved feature criteria, the App never approving its own PR.
- **Proposed (owner decisions):** separate test and fix sessions with OS-enforced frozen tests (ADR 0014); the human gate reviews the contract and test diff, boundary changes always get a maintainer, the reviewer prefers another model family (ADR 0015); an orchestrator-owned verify-and-continue loop, mutation findings on changed lines, optional holdouts and a longer quiet-escape list (ADR 0016).
- **Not adopted:** Claude Code-specific settings (Warden is harness-agnostic), StrongDM's no-human-review rule and LLM-scored scenarios, the article's figures as thresholds, and the article's own protected-path list. The owner ruled on 2026-11-27 that `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.opencode/`, `.claude/` and `.cursor/` are human-gate paths (PRD owner decisions).
- **Owner rulings (2026-11-25):** bug reproducers need no maintainer look for now, to be tested; boundary changes come to the maintainer as a proposed design, MVP as decision-matrix questions; Warden is review only on contributor PRs (replaces the 2026-11-24 push-fixes ruling); a surviving mutant on a changed line fails the check; hidden acceptance checks are a pilot until they show real catches; the reviewer model is undecided, with per-model review statistics as a longer-term goal.

### External check: Martin, "Unhobbling agent harnesses" (claude.dev, Anthropic, Dec 2026)

Post supplied by the owner on 2026-12-09; its mechanisms checked against Anthropic's docs, changelog and `claude-api` skill source, and its transfer to small open models against the research literature. Full analysis, claim table and ADR-by-ADR verdicts: [CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md](CLAUDE-DEV-UNHOBBLING-AGENT-HARNESSES.md).

- **Holds:** the mechanisms (effort levels and defaults, always-on thinking on Opus 5.5, the `reasoning_extraction` refusal, `/goal`, the audit commands, the report-problems guidance). The advice to drop verification instructions is Anthropic's for Opus 5 and 5.5 only. Self-correction without an outside signal can hurt small models (Huang et al., ICLR 2024; Zhang et al., ACL 2024); too-small budgets backfire on small models too (TALE).
- **Post-only:** every benchmark number (internal 44-ticket toy benchmark, anti-patterns planted by the authors) and the 80% Claude Code prompt cut. No source says any of it applies to non-Claude models.
- **Already in Warden:** deterministic final checks, review once per head, effort raised on a detected loop instead of prompt text, no mandatory delegation, no unmeasured limits, requalification per model and settings, replay with intervals.
- **Proposed:** ADR 0036 (every limit that applies is stated to the session, any cut stated, one optional environment-problem report routed as an outage or decision); always send an explicit effort and raise it before adding text (ADR 0033); prompt text without emphasis on enforced rules, with each method scaffold replayed with and without on the pool model (ADR 0028); skill descriptions that offer rather than mandate (ADR 0035); stale "default 3" and 4,000-character tail text corrected (ADRs 0005, 0014, 0016, PRD §5).
- **Not adopted:** the post's numbers as targets; deleting structure on frontier evidence; a model-judged completion check as a gate; a stronger model as verifier.
- **For the owner:** the post keeps hard limits as backstops and limits retries, against the 2026-11-29, 2026-12-05 and 2026-12-07 rulings; listed in PRD §12, not changed. The §5 three-round and three-cycle escalations, unset in code, were decided 2026-12-09 (@trek-e): "Keep them at three"; the code defaults follow in a later change.

## Implications for Roadmap

The six phases match the owner's six v1 rollout stages.

### Phase 1: Foundation
- **Why first:** every task reads labels and the ledger. Ledger concurrency and versioning can't be added later on live PRs, and credential and isolation guards must exist before any AI runs. Settles conflicts 1, 3, 4, 5 and 6, plus the runner half of 7.
- **Delivers:**
  - Repo skeleton and CI: Biome, tsc, Vitest, the dist diff check, plugin validate, actionlint and zizmor.
  - Core: config (defaults, TypeBox schema, migration scaffold, `examples/gsd-core.yml`), the state machine, the App client with read and write tokens, and the ledger codec, both stores and the concurrency protocol.
  - `/warden setup`: labels, starter config, `stale.yml` detection and workflow templates.
  - Intake for issues only.
  - Sweep: issue clocks, label reconciliation, metrics, new-PR labelling by polling, and PR nudges only where the maintainer responded.
  - Kill switch: repo variable plus a local STOP file.
  - Runner skeleton with every preflight guard, switched off.
  - launchd install and the bucket report.
- **Avoids:** P3, P4, P10, C3, C4, launchd quirks, and config or release version skew.
- **Gate:** the bucket report matches the maintainer's sense of the backlog.

### Phase 2: Review Shadow
- **Why here:** this is the riskiest AI path, but it can't affect anything outside the machine. It proves zero re-reviews and finding quality. Building the sink and the outbox here means Phase 3 is a swap, not a rewrite.
- **Delivers:**
  - Gatherer working from a bare mirror.
  - Effective delta and fingerprints.
  - Tiers and deterministic gates.
  - Packet builder.
  - Review, specialist and verifier agents, with their result schemas.
  - Validator.
  - ShadowSink with LocalLedger, and the outbox.
  - Runner batch loop: caps, turn limits, wall clock, leases, catch-up and result subtypes.
  - Shadow report with agreement capture.
  - Red-team PR suite.
- **Avoids:** P1, P5, P8 (measurement) and P9.
- **Gate:** at least 7 in 10 blocking findings agreed with, and zero head re-reviews.

### Phase 3: Review Live
- **Why here:** only the sink changes. Sweep can close stale PRs only once reviews are actually being posted.
- **Delivers:**
  - GitHubSink: one COMMENT review pinned to the reviewed SHA, with validated inline positions.
  - Voice header and decision card.
  - `/warden gate` and `/warden wontfix F<n>`, accepted only from the maintainer's login.
  - Sweep PR nudges and closes, with clocks starting at go-live and a daily cap.
  - Flipping PRs to `needs-rereview`.
- **Avoids:** P6, P7, the P10 wording issue, and P8 (caps).
- **Gate:** maintainer minutes per PR go down, and contributors aren't confused.

### Phase 4: Triage and Claim
- **Why here:** triage needs the poster and the gate from Phase 3. Claim matters only once triage starts confirming bugs.
- **Delivers:**
  - The triage adapter (conflict #2).
  - Issue ledger.
  - Interactive lanes in `/warden gate`.
  - Claim workflow: offer detection, window and expiry, recorded as a label plus a ledger entry, then the move to `ready-for-agent`.
- **Avoids:** C2, and P1 through token isolation, since triage has Bash.
- **Gate:** 9 in 10 issues labelled the way the maintainer would.

### Phase 5: Implement and Rework
- **Why here:** needs the `ready` issues from Phase 4 and the live review loop from Phase 3. Conflict #7 (isolation) blocks this phase, and conflict #1 (continuation) is built here.
- **Delivers:**
  - Throwaway worktrees with isolated settings, and enforced sandbox or isolation.
  - Implement and rework skills that run the configured test and preflight commands.
  - Commit-range validator.
  - Poster pushes to `warden/**` and opens the PR with Merge Danger and the evidence of the failing run.
  - Throttles of one per day and one open bot PR.
  - Human gate after 3 rework rounds.
  - `Co-authored-by` credit.
  - Docs for the repo ruleset.
- **Avoids:** P2 and C1. Pair the "merged after a quick look" gate with an escaped-defect metric so it can't be gamed.
- **Gate:** bot PRs merge after a quick look more often than they bounce.

### Phase 6: Retro and Release
- **Why here:** Retro needs the maintainer review comments that Phases 3–5 produce.
- **Delivers:**
  - Collector of maintainer-only comments, filtered by numeric ID.
  - Retro skill, applying the correction ladder (FRAMEWORK-CORRECTIONS.md): each recurring correction lands on the strongest rung it can express — design change > lint rule with root-cause error message > test/verification > `REVIEW.md` line.
  - Weekly PR to `REVIEW.md` or lint config, showing which rung each rule landed on, the running rule count and conflicts.
  - Release: v1.0.0 tag, changelog with migration notes, adopter docs including separate-user isolation, an upgrade rehearsal, and a second repo onboarded from the docs in an afternoon.
- **Avoids:** injection through learning from anyone's replies, `REVIEW.md` bloat, and breaking adopters on release.
- **Gate:** the weekly rules PR lands, the second repo is onboarded, and v1.0.0 is tagged.

### Phase Ordering Rationale
- State, ledger, config and auth come first because everything depends on them, and schema v1 is hard to migrate on live PRs.
- Sweep is split on purpose: issue clocks in Phase 1, PR closes in Phase 3.
- Claim is an Actions task with no AI, but it lands in Phase 4 because nothing feeds it before then.
- Version discipline (`schemaVersion`, `ledgerVersion`, compatibility checks) starts in Phase 1, even though release hardening happens in Phase 6.

### Research Flags
- **Phase 2 needs research:**
  - Whether `--restricted` together with subscription OAuth and `--plugin-dir` works.
  - Limits on the JSON Schema subset that structured output accepts.
  - Which fields signal a usage limit under subscription auth.
  - The shape of the `system/init` event.
  - The interdiff algorithm against real rebase fixtures.
- **Phase 4 needs research:**
  - A spike of the real `/triage-review` under `--dry-run` with writes denied.
  - The command's artifact formats.
  - How to load settings for it.
- **Phase 5 needs research:**
  - Claude Code sandbox configuration on macOS.
  - A LaunchAgent and OAuth running under a separate macOS user.
  - What DCO/CLA checks do with commits the App authors.
- **Phase 6 (Retro) has a defined decision procedure** in FRAMEWORK-CORRECTIONS.md; its open research is the Biome v2.6 JavaScript-plugin API (developer preview) for custom lint rules with root-cause error messages, and the two-severity trick (error for new code, warn on a legacy file list) in whatever linter the adopting repo uses.
- **Phases 1 and 3 follow standard patterns:** Phase 1 only needs quick tests of TypeBox 1.x and the comment size limit.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Verified against the installed CLI 2.1.322, the launchd man page, the npm registry and the actions' action.yml files. TypeBox 1.x and the `--restricted` interactions are MEDIUM. |
| Features | MEDIUM | The categories are judgment calls based on the PRD/ADRs and official vendor docs. Web sources are LOW. |
| Architecture | MEDIUM | Platform facts are quoted from docs, but the design itself hasn't been tested on a live repo. Its use of `pull_request_target` is overridden by conflict #4. |
| Pitfalls | MEDIUM | Official docs back the platform behaviour. Incident reports are LOW, and several items are inference. |

**Overall:** MEDIUM-HIGH.

### Gaps to Address
- The seven owner decisions above, especially #2 and #7, which reshape Phases 4 and 5.
- Defining buckets A–F.
- Whether `--restricted` and `--setting-sources` work with OAuth and `--plugin-dir` (Phase 2 spike).
- The comment size limit of about 65,536 characters (test in Foundation).
- How usage-limit signals appear, given the volatile shared-limit policy (Phase 2).
- Keychain and OAuth under launchd for a separate user (Phase 5).
- How won't-fix is captured: thread resolve via `isResolved`, or a `/warden wontfix` comment (decide in Phase 3).
- GitHub disables scheduled workflows after 60 days with no repo activity, so show "last Sweep run" in the report.
- How claims work for users outside the org (Phase 4).

## Sources
- **Talk, read in full 2026-11-14 (HIGH for what it claims; team metrics self-reported):** Lauren Tan, "All Code Is Slop (Except Mine)", AI Engineer CODE 2026 — https://www.youtube.com/watch?v=ZZ19zhYnDKY (channel upload: https://www.youtube.com/watch?v=O_zcc6Xl12g; reading edition: https://ai.engineer/code/2026/talks/lauren-tan; transcript archived at sources/lauren-tan-slop-transcript.md). Tooling facts: Biome v2.6 JS plugins (https://biomejs.dev/blog/biome-v2-6), ESLint no-restricted-syntax, dependency-cruiser, antithesishq/bombadil.
- **Book, sections read in full 2026-11-14 (HIGH for what it claims; data circa 2009–2010, pre-AI):** Bob Hughes, *Software Engineering Best Practices*, McGraw-Hill (2010) — user-provided PDF https://repo.darmajaya.ac.id/4704/1/Software%20Engineering%20Best%20Practices%20%28%20PDFDrive%20%29.pdf; analysis in BOOK-SE-BEST-PRACTICES.md.
- **Talk, read in full 2026-11-14 (HIGH for what it claims; product numbers self-reported):** Zach Lloyd, "How to Build a Software Factory That Improves Itself", Warp — https://www.youtube.com/watch?v=nKjPBAw_N_0 (uploaded 2026-11-09; reading edition: https://ai.engineer/talks/nKjPBAw_N_0-build-software-factory-that-improves-itself; transcript archived at sources/lloyd-factory-transcript.md); analysis in TALK-FACTORY.md.
- **Talk, read in full 2026-11-18 (HIGH for what it claims; LOW as outcome evidence: self-reported single-user demo):** Matt Pocock, "Watch me ship a 21,000-line feature with mattpocock/skills" — https://www.youtube.com/watch?v=jVBlkOF8sHk; skill sources read via the GitHub API from https://github.com/mattpocock/skills (`retro`, `pr`, `triage`, `implement-spec`, `in-progress/software-factory`); analysis in TALK-POCOCK-WALKTHROUGH.md (transcript deliberately not archived).
- **Talk, read in full 2026-11-14 (HIGH for what it claims; motivating stats are his citations of "public research", not independently verified):** Rajath Mahendrappa Kotyal, "Your Spec Has Bugs. Catch Them Before Your Agent Codes.", AWS — https://www.youtube.com/watch?v=0EnLxIbAvYk (uploaded 2026-11-11; reading edition: https://ai.engineer/talks/0EnLxIbAvYk-your-spec-has-bugs-catch-them-before; transcript archived at sources/kotyal-spec-transcript.md); analysis in TALK-SPEC-BUGS.md.
- **Talk, read in full 2026-11-19 (HIGH for what it claims; scale/speed numbers self-reported):** Fabian Hedin, "What it takes to set intelligence free", Lovable — https://www.youtube.com/watch?v=pZWPq_ZAmM4 (transcript archived at sources/hedin-lovable-transcript.md; event/date unconfirmed); analysis in TALK-LOVABLE.md.
- **Talk, read in full 2026-11-22 (HIGH for what it claims; his usage data self-reported and unverified):** Armin Ronacher, "Build the Workshop Before the Software Factory", Earendil, AI Engineer — https://www.youtube.com/watch?v=JNexz3Tbiu8 (transcript archived at sources/ronacher-workshop-before-factory-transcript.md); first-party checks: https://blog.cloudflare.com/code-mode/, https://github.com/earendil-works/pi, https://earendil.com/posts/pi-1-0/, https://lucumr.pocoo.org/2026/5/24/pi-oss/; analysis in TALK-RONACHER-WORKSHOP.md.
- **Talk, read in full 2026-11-23 (HIGH for what it claims; numbers unverified):** Dex Horthy, "12 Rules for a Software Factory That Doesn't Ship Slop", Factory, AI Engineer — https://www.youtube.com/watch?v=-NFMsM2y0Vk (transcript archived at sources/horthy-12-rules-software-factory-transcript.md); first-party checks: https://arxiv.org/abs/2603.24755, https://scbench.ai, https://github.com/dmmulroy/anti-slop, https://gist.github.com/dexhorthy/4cc96f01be5b1208519e75dad250a948, https://pages.faros.ai/hubfs/AI_Engineering_Report_2026_The_Acceleration_Whiplash_Faros.pdf; analysis in TALK-HORTHY-12-RULES.md.
- **Talk, read in full 2026-11-24 (HIGH for what it claims; LOW as evidence, design anecdotes):** Katie Dill, "How to scale intent, quality, and artistry with AI", Stripe, Lenny & Friends Summit 2026 — https://www.youtube.com/watch?v=GLvFTMtw4Jk (transcript archived at sources/dill-zombie-ui-transcript.md); checks: https://en.wikiquote.org/wiki/Christopher_Alexander, https://en.wikipedia.org/wiki/Gutenberg_Bible, https://nabeelqu.substack.com/p/what-makes-art-great; analysis in TALK-DILL-ZOMBIE-UI.md.
- **Talk, read in full 2026-11-25 (HIGH for what it claims; MEDIUM as evidence, result figures self-reported):** Jarred Sumner, "How to Ship Millions of Lines of Agent-Written Code", Anthropic, AI Engineer — https://www.youtube.com/watch?v=TvsF67C2F54 (transcript archived at sources/sumner-millions-of-lines-transcript.md); checks: https://bun.com/docs/compiler/aot, https://bun.com/bun-aot-how, https://bun.com/docs/compiler/compatibility, https://bun.com/blog/bun-in-rust, https://www.infoq.com/news/2026/09/bun-ai-rewrite-zig-rust-4-months/, https://simonwillison.net/2026/Jul/8/rewriting-bun-in-rust/, https://bun.sh/blog/bun-joins-anthropic, https://github.com/googleprojectzero/fuzzilli, https://browserbench.org/announcements/jetstream3/; analysis in TALK-SUMNER-AGENT-WRITTEN-CODE.md.
- **Talk, read in full 2026-12-04 (HIGH for what it claims; every number an anecdote; product claims are the vendor's):** Ross Cefalu and Dex Horthy, "Stop Prompting, Start Delegating", Factory, AI Engineer — https://www.youtube.com/watch?v=OU0iA4Xo3Xw (transcript archived at sources/cefalu-horthy-stop-prompting-start-delegating-transcript.md); first-party checks: https://aiewf.app/sessions/s0094, https://docs.factory.com/workstreams/overview, https://docs.factory.com/workstreams/shared-folder, https://docs.factory.com/workstreams/automations.md, https://docs.factory.com/api-reference/sessions, https://factory.com/news/missions, https://factory.com/news/missions-architecture, https://factory.com/news/what-it-takes-for-coding-agents-to-complete-large-software-tasks, https://factory.com/news/using-linters-to-direct-agents, https://github.com/Factory-AI/eslint-plugin, https://github.com/humanlayer/skills, https://github.com/dmmulroy/anti-slop; analysis in TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md.
- **Talk, read in full 2026-12-05 (HIGH for what it claims; field cases self-reported):** Yacine Mahdid, "Agent Shapes: From Long-Horizon to Open-Ended", AI Engineer — https://www.youtube.com/watch?v=QMtY2ZVLyUY (auto-captions; transcript not archived); first-party checks: https://arxiv.org/abs/2512.24601, https://arxiv.org/abs/2603.05218, https://arxiv.org/abs/2611.05306, https://arxiv.org/abs/2605.09998, https://arxiv.org/abs/2608.23552, https://arxiv.org/abs/2512.08296, https://arxiv.org/abs/2609.24967, https://arxiv.org/abs/2609.37725, https://www.kimi.ai/blog/kimi-k2-5, https://www.primeintellect.ai/blog/measuring-autonomous-research, https://www.appliedcompute.com/research/production-rl; analysis in TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md.
- **Follow-up sources, read 2026-11-26 (HIGH):** https://abseil.io/resources/swe-book/html/ch12.html, https://medium.com/@kentbeck_7670/test-desiderata-94150638a4b3, https://mir.cs.illinois.edu/gyori/pubs/fse14reduction.pdf, https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents, https://www.anthropic.com/engineering/statistical-approach-to-model-evals, https://itl.nist.gov/div898/handbook/pmc/section3/pmc332.htm, https://research.google/blog/resolving-code-review-comments-with-ml/, https://itl.nist.gov/div898/handbook/eda/section3/eda35h.htm, https://itl.nist.gov/div898/handbook/pmc/section3/pmc324.htm, https://sre.google/workbook/alerting-on-slos/, https://knowledge-for-policy.ec.europa.eu/sites/default/files/jrc47008_handbook_final.pdf (front matter verbatim; detail summarised); analysis in TALK-SUMNER-AGENT-WRITTEN-CODE.md, "Follow-up research".
- **Docs, read 2026-11-24 (HIGH for what each project documents; untested against Warden):** the OpenAI OpenAPI spec (openai/openai-openapi 2.3.0), Open Responses, the Anthropic API reference and Claude Code gateway protocol; model-server docs and changelogs for mlx-serve (github.com/ddalcu/mlx-serve, mlxserve.com), Ollama, LM Studio, llama.cpp, vLLM, SGLang, NVIDIA NIM and hosted API, mlx-lm and LiteLLM; OpenCode and pi provider docs; Claude Code LLM gateway docs; Objective-See LuLu, Apple Developer Forums on `sandbox-exec`, NVIDIA confidential computing. Links inline in [MODEL-CONNECTIONS.md](MODEL-CONNECTIONS.md).
- **Primary (HIGH):**
  - Local CLI help and `auth status` for Claude Code 2.1.322.
  - `man launchd.plist`.
  - The npm registry.
  - action.yml for actions/stale v11 and create-github-app-token v3.
  - code.claude.com docs: cli-reference, headless, permission-modes, authentication/iam, permissions, plugins-reference, marketplaces, agent-sdk.
  - docs.github.com: REST best practices, rate limits, compare, installation tokens, concurrency, workflow triggers.
  - GitHub changelog of 2026-11-02 announcing the `pull_request_target` block on 2026-12-02.
  - `~/.claude/commands/triage-review.md`, read directly.
- **Secondary (MEDIUM):**
  - Docs for CodeRabbit, Copilot review and coding agent, Claude Code Review, gh-aw and Dependabot.
  - Apple's launchd docs and forums.
  - The support article on plan usage for `claude -p`.
- **Tertiary (LOW):**
  - arXiv 2305.18150 and 2605.16706.
  - Uber uReview.
  - PromptPwnd, s1ngularity and GitLost.
  - Vendor blogs on AI review noise.

---
*Research completed: 2026-11-10. Ready for roadmap: yes, once the owner decisions above are made.*
