# Why Dependabot PRs stall under a strict required-checks policy, and the documented fixes

**Domain:** Keeping Dependabot PRs merging automatically on `main` when the ruleset requires status checks and `strict_required_status_checks_policy` (branch must be up to date).
**Researched:** 2026-12-05, against `main` at `6f64388`. Primary sources only (docs.github.com, the dependabot-core repository); each claim carries its URL.
**Confidence:** HIGH for what the docs state. Every place the docs are silent is marked **UNVERIFIED (docs silent)** rather than filled from memory.

> **Status: research + recommendation.** No workflow, ruleset or Dependabot config is changed by this note.

## Verdict

Under a strict policy GitHub documents no mechanism that brings a Dependabot PR up to date by itself when it is only *behind* (no conflict). Dependabot rebases on conflict or when a manifest changes on the target branch; auto-merge only waits. Fixes, in the order GitHub's own docs favour:

1. **Merge queue** (GitHub's designed answer to "up to date" under churn). Blocker: the built-in `GITHUB_TOKEN` cannot add PRs to the queue, so the existing auto-merge workflow needs a GitHub App token.
2. **A push-to-`main` workflow that comments `@dependabot rebase`** on open Dependabot PRs. Free, needs no extra token (a comment made with `GITHUB_TOKEN` is read by Dependabot; Dependabot's own force-push triggers CI normally).
3. **Drop the strict flag** (loose policy). Free, but merges can land untested against newest `main`.

Do not use `PUT .../update-branch` with `GITHUB_TOKEN`: the merge commit it pushes starts no workflows, so the required checks never run on it.

## 1. Dependabot rebasing

- Default: Dependabot rebases open PRs "when Dependabot detects any changes to a version or security update pull request"; it checks at the scheduled run, on reopening, on a `target-branch` change, and "when a Dependabot pull request conflicts after a recent push to the target branch". [Options reference, rebase-strategy](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference)
- `rebase-strategy: disabled` stops this; PRs opened before the change keep being rebased until 30 days after they were opened. Same source.
- "By default, Dependabot automatically rebases pull requests to resolve any conflicts." It stops rebasing after extra commits are pushed (unless a commit message contains a skip string such as `[dependabot skip]`), and stops after the PR has been open 30 days. [Managing Dependabot PRs](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/managing-pull-requests-for-dependency-updates)
- `@dependabot rebase` "Rebases the pull request"; `@dependabot recreate` "Recreates the pull request, overwriting any edits". The reference lists no further conditions. [Comment commands](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-pull-request-comment-commands)
- A maintainer states Dependabot "currently rebases PRs automatically when dependency manifests change in the target branch", not whenever a PR falls behind; the request for "always rebase when out of date" is still open (reopened 2023-01-14), and a maintainer notes the PRs "need to be merged one-by-one". [dependabot-core #2224](https://github.com/dependabot/dependabot-core/issues/2224)
- So "behind but not conflicting" PRs are not rebased automatically. UNVERIFIED (docs silent): whether `@dependabot rebase` is refused for an edited PR; the only documented stop for edits is the extra-commit rule above.

## 2. `gh pr merge --auto` / `enablePullRequestAutoMerge` under a strict policy

- "Auto-merge merges a pull request automatically after all required reviews and status checks pass." It must be enabled for the repository. [Automatically merging a PR](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request)
- The page says auto-merge is disabled if someone without write permission pushes to the head branch. It says nothing about updating the head branch from the base.
- **Exact statement:** GitHub's documentation does not say that auto-merge updates the branch, and states no interaction with "Require branches to be up to date". **UNVERIFIED (docs silent).** The documented behaviour is only "waits for requirements"; a strict policy makes "branch is up to date" one of the requirements, so a PR that is BEHIND is not mergeable until something else updates it. (The GraphQL `enablePullRequestAutoMerge` reference was not retrievable; the REST/CLI pages above are the evidence.)
- Dependabot's own guide shows the `gh pr merge --auto --merge "$PR_URL"` workflow and says to enable "Require status checks to pass before merging" for Dependabot PRs. [Automating Dependabot with Actions](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/automating-dependabot-with-github-actions)

## 3. `PUT /repos/{owner}/{repo}/pulls/{n}/update-branch`

- "Updates the pull request branch with the latest upstream changes" by merging the base HEAD into the PR branch. Optional `expected_head_sha` (422 on mismatch); statuses 202, 403, 422 ("or the endpoint has been spammed"). A GitHub App needs write on contents of the head repository. [REST pulls](https://docs.github.com/en/rest/pulls/pulls#update-a-pull-request-branch)
- "events triggered by the `GITHUB_TOKEN` will not create a new workflow run", except `workflow_dispatch` and `repository_dispatch`. [Triggering a workflow](https://docs.github.com/en/actions/using-workflows/triggering-a-workflow) Consequence (inference from these two quotes): the merge commit pushed by update-branch under `GITHUB_TOKEN` runs no `pull_request` workflows, so the five required checks stay unreported on the new head and the PR stays blocked.
- A token that does re-trigger CI must not be `GITHUB_TOKEN`: GitHub recommends a GitHub App when `GITHUB_TOKEN` lacks what is needed, with a personal access token as the alternative. [Automatic token authentication](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication) (that page does not itself state the re-trigger rule; it is stated in the previous bullet's source.)

## 4. Merge queue

- Adding PRs: the web button "Merge when ready"; `gh pr merge` adds to the queue if required checks passed, otherwise enables auto-merge; GraphQL `enqueuePullRequest` adds only if addable now. If a PR cannot join immediately, "GitHub enables auto-merge and adds the pull request to the queue when requirements are met". [Merging with a merge queue](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/merging-a-pull-request-with-a-merge-queue)
- **Token:** "If the target branch uses a merge queue, the built-in `GITHUB_TOKEN` cannot add pull requests to the queue." So the current `dependabot-auto-merge.yml` would not work with a queue; it needs a GitHub App installation token (or PAT). [Automating Dependabot with Actions](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/automating-dependabot-with-github-actions)
- **Workflows must listen to `merge_group`:** "must use the `merge_group` event to trigger your GitHub Actions workflow"; it "is separate from the `pull_request` and `push` events". Every workflow that reports a required check needs `on: merge_group`. [Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
- Queue settings: merge method (merge, squash, rebase), build concurrency (1 to 100), min/max group size, wait time, status-check timeout, "only merge non-failing pull requests". Same page.
- **Ruleset rule** `merge_queue`, all parameters required: `check_response_timeout_minutes` (1-360), `grouping_strategy` (`ALLGREEN`, `HEADGREEN`), `max_entries_to_build` (0-100), `max_entries_to_merge` (0-100), `merge_method` (`MERGE`, `SQUASH`, `REBASE`), `min_entries_to_merge` (0-100), `min_entries_to_merge_wait_minutes` (0-360). [REST rules](https://docs.github.com/en/rest/repos/rules)
- **Availability:** the docs pages fetched (managing, merging with, plans) state no plan or visibility rule: **UNVERIFIED (primary docs silent)**. Non-primary evidence only: a community thread says queues "don't seem to be available for private repos of organizations that use the Teams plan" and one reply reports they worked on Teams ([community #201908](https://github.com/orgs/community/discussions/201908)). This repo is public and org-owned, so it is the case most likely to be eligible; confirm by creating the rule (the API rejects it if unavailable) before relying on it.
- Queue and strict policy: the merge-queue docs describe the queue as the mechanism that merges "after required checks pass" on a busy branch ([Merging with a merge queue](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/merging-a-pull-request-with-a-merge-queue)); the page does not say whether `strict_required_status_checks_policy` must be turned off. UNVERIFIED (docs silent): test on a branch.

## 5. Dropping the strict policy

- "Require branches to be up to date before merging" checked = strict: the topic branch "must be up to date with the base branch before merging". Unchecked = loose: the branch need not be current; required checks still must pass. [Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- Trade-off (inference): loose mode tests the PR against the base as of its last run, so two PRs that each pass can combine into a broken `main`. `checks.yml` also runs on `push` to `main`, which would detect that after the fact, not prevent it.

## 6. Dependabot-triggered workflow constraints

- For `pull_request` and similar events, `GITHUB_TOKEN` is read-only by default; "Secrets are populated from Dependabot secrets. GitHub Actions secrets are not available."; for `pull_request_target` on a PR whose base ref Dependabot created, the token is read-only and secrets are unavailable; these limits hold "even if the workflow is re-run by a different actor". [Dependabot on Actions](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-on-actions)
- The auto-merge example uses `on: pull_request` with explicit `contents: write` and `pull-requests: write` job permissions. [Automating Dependabot with Actions](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/automating-dependabot-with-github-actions) That page does not discuss `pull_request_target` or zizmor. This repo's stance (no `pull_request_target`, zizmor clean) is its own, recorded in `checks.yml:7` and `dependabot-auto-merge.yml:3`; nothing in these docs requires abandoning it. A GitHub App secret for a queue-enqueue step would have to be a **Dependabot secret**, not an Actions secret.

## 7. Updater workflow (scheduled or on push to `main`)

Two documented shapes:

- **Comment `@dependabot rebase`** on open Dependabot PRs that are BEHIND. Dependabot then force-pushes with its own identity, which runs `pull_request` CI normally. The comment can be posted with `GITHUB_TOKEN` (`pull-requests: write`); no App or PAT. Constraint: Dependabot stops rebasing after extra commits or 30 days ([Managing Dependabot PRs](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/managing-pull-requests-for-dependency-updates)). Community workflows use this pattern; the upstream maintainers suggest it as the workaround ([#2224](https://github.com/dependabot/dependabot-core/issues/2224)).
- **Call `update-branch`**: only useful with a GitHub App installation token (preferred) or PAT, per section 3, so CI re-runs. Costs a merge commit per PR and, unlike the rebase comment, works for any author.
- Rebase serialises: each merge to `main` makes the others BEHIND again, so N open PRs need N merge-then-rebase rounds ([#2224](https://github.com/dependabot/dependabot-core/issues/2224): PRs "need to be merged one-by-one"). Only a merge queue removes that.

## What applies in this repo

Read: `.github/dependabot.yml` (no `rebase-strategy`, so default auto-rebase on conflict or manifest change), `.github/workflows/dependabot-auto-merge.yml` (`on: pull_request`, `GITHUB_TOKEN`, `gh pr merge --auto --merge`, skips `version-update:semver-major`), `.github/workflows/checks.yml` (triggers `pull_request`, `push: main`, `workflow_dispatch`; **no `merge_group`**), `.github/rulesets/main-protection.json` (`strict_required_status_checks_policy: true`, six required checks, no `merge_queue` rule, no bypass actors).

Causes that apply:

1. **Strict policy + only-behind PRs are not auto-rebased** (sections 1, 2). This is the documented cause. Dependabot rebases on conflict or manifest change, and auto-merge only waits.
2. **Auto-merge is armed only when the workflow runs on a `pull_request` event** (opened, synchronize, reopened). A PR that is merely behind produces no event, so nothing re-arms or updates it. (Inference from the workflow's `on:`.)
3. **A merge queue is not currently possible** with this workflow: `GITHUB_TOKEN` cannot enqueue, and `checks.yml` and `codeql.yml` lack `merge_group`.
4. **Major updates are deliberately excluded** from auto-merge by the workflow's `if`. Snapshot at read time (`gh pr list`): #209, #210, #211 (TypeScript 6 to 7, `@types/node` 22 to 26) are BEHIND with no auto-merge armed, by design, not by bug; #205 and #206 had auto-merge armed and were BLOCKED while required checks were still pending or unreported (#205 was not behind). So the stall seen on majors is policy; the stall on minors needs the fixes below.

Not applicable: Dependabot-token limits (the workflow uses explicit permissions and no secrets), `pull_request_target` issues, `rebase-strategy: disabled`.

## Ranked recommendation

1. **Free, do now: push-to-`main` updater that comments `@dependabot rebase`** on open Dependabot PRs whose `mergeStateStatus` is `BEHIND` (and `BLOCKED` when not a check failure, since GitHub can report BEHIND as BLOCKED, so compare against `main` with the compare API instead). `GITHUB_TOKEN` with `pull-requests: write`; zizmor-compatible; no new secret. Also add `workflow_dispatch` for manual runs. Limit: serial rounds; PRs older than 30 days or with extra commits are not rebased.
2. **What GitHub recommends for the underlying problem: merge queue.** Owner prerequisites: create a GitHub App (Contents and Pull requests write), install it, store its key as a **Dependabot secret**; add `merge_group` to every required-check workflow; add a `merge_queue` rule to `main-protection.json`; verify eligibility by applying the rule first (availability UNVERIFIED in primary docs). Switch `dependabot-auto-merge.yml` to the App token for the enqueue step. Whether strict can stay on is UNVERIFIED; test on a throwaway branch.
3. **Needs an App or PAT: `update-branch` updater.** Only if the rebase-comment route proves insufficient; a GitHub App installation token is preferred over a PAT (same App as in item 2 would serve).
4. **Free, weakest: drop strict.** Removes the stall, accepts untested-combination merges; mitigated only by the existing post-merge `push: main` run.
