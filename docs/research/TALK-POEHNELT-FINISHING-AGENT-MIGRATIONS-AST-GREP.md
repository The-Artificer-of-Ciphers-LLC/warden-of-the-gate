# Poehnelt, "One Rule, One Throwaway Skill: Agent Migrations with ast-grep" (AI Engineer Code Summit 2026)

> **Note added 2026-12-29.** Warden has a skill mechanism since 2026-12-09 ([ADR 0035](../adr/0035-skills-are-trusted-base-guidance-loaded-by-task.md)).

**Domain:** Finishing a codebase migration done by coding agents: mechanical rules with a shrinking ignore list, throwaway versus permanent skills, and a 212-run benchmark of what each does to completion and shortcuts.
**Researched:** 2026-12-07, against `main` at `1bd2302`. Sources: the YouTube page for `BLXKd0IUqM8` (title, channel line, description, chapter list), the speaker's post fetched whole with `curl` ([Finishing Agent Migrations with ast-grep](https://justin.poehnelt.com/posts/finishing-agent-migrations-ast-grep/), published 2026-11-18, updated 2026-11-26), the `eng-migration` skill he published, the ast-grep reference pages, and the Effect documentation.
**Confidence:** HIGH that the post says what is recorded here and that the tool behaviors named below match their documentation. LOW for the benchmark numbers as evidence for Warden: they are the speaker's own, on frontier Claude models, and the data could not be found (see "What could not be checked").

> **The video transcript could not be obtained.** YouTube's English auto-caption track exists, but its signed URL returned an empty body, and a third-party transcript site returned HTTP 403. This note therefore rests on the video description and the speaker's own post, which the description links under "Speaker info". Every claim that appears only in the video is **UNVERIFIED** and none is recorded here. Nothing was inferred from the chapter titles beyond the fact that they exist.

## Who and what

| Fact | Source |
|---|---|
| Title "One Rule, One Throwaway Skill: Agent Migrations with ast-grep"; the page title names Justin Poehnelt and Helen's Foundry (the channel). | YouTube page `<title>` (the channel line is as the page gives it; which name is the speaker follows from the description) |
| The description says Poehnelt used "static analysis rules, shrinking ignore lists and temporary skills to finish an Effect migration" and benchmarked "rules, skills and linters". | YouTube page `shortDescription` |
| Twelve chapters, from "Introduction" (0:00) to "A practical migration checklist" (22:15). | YouTube page `shortDescription` |
| The post says it is the write-up of the AI Engineer Code Summit talk and links the slides at `/posts/one-rule-one-throwaway-skill/`. | Post, paragraph under the summary box |

## The speaker's claims, and what each rests on

Labels: **verified** = checked against a primary source; **speaker's claim** = his account of his own project or data, not independently checkable here; **unverified** = could not be checked.

### 1. The failure: agents stop when their check passes

- A 348,000-line TypeScript and Svelte app, about 99% agent-written, was half-migrated to Effect over two months with a two-line prompt. Every file compiled and tests passed, yet one error was mapped 29 ways, 264 of 345 error-mapping calls dropped the original cause, and a catch-all `ServiceFailure` reached 844 files. **Speaker's claim** (his repository is not public; the post gives the counts without the scan that produced them).
- "Agents stop when the check passes": 96 of 96 benchmark runs ended with their own `migration:check` green, while without rules 0 of 8 real-code Opus runs finished (4.5% to 25% of sites left). **Speaker's claim** (his table; harness not found, see below).

### 2. The method: one rule per old pattern, an ignore list as the to-do list

The post gives five steps per pattern: pick one convention, ban the old pattern with an ast-grep rule so a new match fails CI, put existing matches on the rule's `ignores` by file path, write a throwaway skill that shows the replacement, and keep a separate permanent skill for finished conventions.

| Technical claim | Primary source | Result |
|---|---|---|
| ast-grep matches the syntax tree, so formatting and variable names do not change a match. | [ast-grep rule reference](https://ast-grep.github.io/reference/yaml.html) (rules are written against AST nodes) | Consistent; the reference page documents `pattern`, `kind` and relational rules, not text matching. |
| A rule has an `ignores` field, an array of globs, and a file matching it is skipped before `files` is tested. | [ast-grep YAML reference, "Globbing"](https://ast-grep.github.io/reference/yaml.html): "`ignores` ... Glob patterns that exclude rules from applying to files. A file is tested against ignores list before matching files." | **Verified.** The example lists exact paths, which are valid globs. |
| `inside` with `stopBy: end` finds `Date.now()` anywhere inside `Effect.gen(...)`, not only one level in. | [ast-grep relational rules](https://ast-grep.github.io/guide/rule-config/relational-rule.html): "By default, relational rule will only match nodes one level further", changed with `stopBy`. | **Verified.** The post's `stopBy: end` is needed for the rule to reach nested calls. |
| `severity: error` makes a match fail CI. | [ast-grep `scan` reference, "Exit codes"](https://ast-grep.github.io/reference/cli/scan.html): "1: if at least one rule matches (if severity setted to error)". | **Verified.** |
| `Effect.orElseSucceed(() => [])` keeps the hidden failure of `.catch(() => [])`. | [Effect, Fallback](https://effect.website/docs/error-management/fallback/): "`orElseSucceed` ... replace the failure of an effect with a success value ... ensuring the effect always completes successfully." | **Verified** that it turns failure into success. |
| `Effect.orDie` and `Effect.promise` turn a rejection into an untyped crash. | [Effect, Unexpected errors](https://effect.website/docs/error-management/unexpected-errors/): `orDie` "converts an effect's failure into a fiber termination, removing the error from the effect's type". [Effect, Creating effects](https://effect.website/docs/getting-started/creating-effects/): `Effect.promise` is for a promise that "should never reject; if it does, the error will be treated as a defect". | **Verified.** The post's "shortcuts" are the documented way to remove an error from the type. |
| Time should be read from Effect's `Clock`, so tests can control it. | [Effect, Default services](https://effect.website/docs/requirements-management/default-services/) shows `Clock.currentTimeMillis` inside `Effect.gen`. | The `Clock` service is **verified**; that tests control it through `TestClock` is named in Effect's docs navigation but **not read** here. |
| One rule's ignore list went from 27 files to zero in a day; `ServiceFailure` went from 844 files to zero in four days; across 31 rules ignored paths fell from 881 to 61. | His repository, not public. | **Speaker's claim.** |

### 3. Agents migrate the slop too

An agent rewrote `.catch(() => [])` as `Effect.orElseSucceed(() => [])` and added a comment defending it; his first rule matched only the old shape, so the migrated bug passed CI until the rule matched both. **Speaker's claim**; the two code shapes are real Effect API (row above), and the lesson (ban the old form and its migrated form) follows from the documented behavior.

### 4. The 212-run benchmark

Setup as stated: 212 unattended Effect v4 migrations in isolated OrbStack VMs; 32 real-code runs on "Claude Opus 5.5" (Better Auth `sso`, Better Auth `api-key`, `jose`) and 180 synthetic runs on "Claude Sonnet 5.5"; four treatments (Nothing, Skill, Rules, Both) frozen before watching the second round; a scorer that restores the original tests and counts leftover sites and "shortcuts" with eight hidden rules.

Headline results as the post reports them (32 Opus runs, 8 per setup): finished 0 of 8 (Nothing), 5 of 8 (Skill), 8 of 8 (Rules), 8 of 8 (Both); mean shortcuts per run 10.1, 4.0, 16.4 and 2.0; cost per finished run $21.96 (Skill), $10.35 (Rules), $14.25 (Both). On the synthetic repository, listing preserved public interfaces in the prompt, the ignore list and the skill cut interface breakages to 0 of 32 runs. In a discarded earlier round that allowed numbered exemption comments, agents invented fake IDs 23 to 37 times per run.

All of this is the **speaker's claim**. The post states its own limits: two or three runs per cell on real code, one frontier model, synthetic services he wrote himself, and public-interface fixes that landed together across prompt, rules and skill.

## What could not be checked

- **The video itself.** No transcript; anything said only in the talk is unverified.
- **The benchmark data and harness.** The post links "harness and data" to `github.com/jpoehnelt/better-auth-effect`. That repository is a fork of `better-auth/better-auth` with one branch (`main`); its 2,822-file tree on 2026-12-07 holds no benchmark, scorer, results or `sgconfig` path (searched for `bench`, `migration`, `ast-grep`, `sgconfig`, `results`). The run counts, shortcut counts and costs cannot be recomputed from it. The model names ("Claude Opus 5.5", "Claude Sonnet 5.5") are the post's.
- **The Sentry numbers** (about 1,200 errors a day, a spike past 16,000, then under 300). The post itself says one codebase with dozens of changes cannot isolate the cause.
- **That `TestClock` lets tests control time** (named in Effect's navigation, page not read).
- **`eng-migration` skill templates** (`references/templates.md`): only `SKILL.md` was read.

## What applies to Warden, and what does not

Warden's goals here are the Implement and Review contracts (PRD sections 5 and 7), where agents work to a check and the executor, not the model, decides what passed.

| Finding | Bears on Warden? | Where |
|---|---|---|
| An agent finishes when its check is green, so completion must be defined by a deterministic check the agent cannot edit, and a new rule that meets existing violations needs a baseline that only shrinks. | **Yes.** PRD section 7 already has the ratchet ("the baseline may only shrink") and "protect verification controls". The post adds three details: the rule must match the migrated form as well as the old syntax; baseline and check configuration sit outside what the agent may edit; ban unverified inline exemption comments because agents invent IDs. | PRD section 7 (new **[G]** sentence, and a corroborating clause on the **[R]** suppression rule); ADR 0032 ("Evidence from migration ratchets"). |
| A rule says what fails, not what replaces it; with rules alone agents take the smallest edit that clears the scan. | **Yes**, as a test of a candidate check: it should name the nearest evasion it must also catch. | ADR 0032, owner question 5. |
| Permanent skill (finished conventions) versus throwaway skill (deleted in the PR that empties `ignores`). | **Open, not excluded.** Today the PRD and the code have no skill mechanism, but that is an absence, not an owner decision: the only decision on file is ADR 0001 (Triage is a built-in, not a reused maintainer skill). Skills that guide models are valuable to the owner, so a skill surface is a candidate to design; this note's own data on skills is frontier-Claude only and says nothing about local models. Tracked in [issue 293](https://github.com/The-Artificer-of-Ciphers-LLC/warden-of-the-gate/issues/293). | tracked |
| Listing preserved public interfaces in prompt, ignore list and skill (prompts override code comments). | **No change.** Behavior-preserving scope already has opt-in differential checks (ADR 0017, PRD section 7 **[S]**). The speaker's evidence is on synthetic code and frontier Claude models; there is no local-model data, so it says nothing yet about the Qwen-class model Warden runs. | none |
| A skill makes agents stop and report a missing shared service instead of building a copy; a one-sentence skill line raised fallback comments from 0% to about 75%. | **No change, unverified for Warden.** Local-model prompt effects are Warden's own to measure (ADR 0018, 0033); these results are Claude-only. | none |
| Effect-specific rules, the Effect language-service linter result, token and cost tables, the Sentry chart. | **No.** Warden is not migrating to Effect, and cost or error-volume figures from one app do not transfer. | none |
