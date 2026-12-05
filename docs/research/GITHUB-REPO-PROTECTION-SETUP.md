# GitHub repository protection setup (research, 2026-12-05)

Goal (owner): CodeQL and Dependabot in place; Dependabot opens and merges its own PRs; a merge can be queued but can never
land until CI is complete and green. Primary sources only (docs.github.com, read 2026-12-05). Where a fetched page did not state a
fact, the gap is marked UNVERIFIED rather than filled from memory.

## Findings in the repo (read from the repo and `gh api`)

- Before this change `main` had no branch protection (`branches/main/protection` returned 404) and no rulesets (`[]`).
  PR 195 merged while checks were pending; its Markdown-links check later failed.
- The repo is public, owned by an organization on the `team` plan; the token has admin on it.
- CI is `.github/workflows/checks.yml`. The five check names, all reported on the latest `main` push run, are `Linux (Node 26)`,
  `Linux (Node 26.0.0)`, `macOS 27 (full test suite, Seatbelt)`, `Markdown links (local files)`, `Workflow audit (zizmor)`.
  All five run on GitHub-hosted runners (runner group "GitHub Actions"; the macOS job uses the hosted label `xcode-27`). No self-hosted runner.
- Ecosystems: npm in `packages/warden` and `proof/p0-runtime` (both with lockfiles); `github-actions` (workflows). `proof/inbox`
  has no dependencies; `proof/p0-runtime/fixtures/*` are fixtures (one deliberately hostile) and are not updated.
- The repo merges with merge commits ("Merge pull request #N"), so linear history is NOT required.

## Rulesets (REST)

- `POST /repos/{owner}/{repo}/rulesets` creates a repository ruleset. `bypass_actors` lists who may bypass; `enforcement` is
  `disabled`, `active` or `evaluate` (`evaluate` needs Enterprise). [REST rules](https://docs.github.com/en/rest/repos/rules)
- Rule types used: `required_status_checks` (array of `context`, optional `integration_id`; `strict_required_status_checks_policy`
  means PRs must be tested with the latest code), `pull_request` (`required_approving_review_count` and others), `non_fast_forward`
  (blocks force push), `deletion`. Also documented: `required_linear_history`, `merge_queue` (needs `merge_method`,
  `grouping_strategy`, timeouts and entry counts). [REST rules](https://docs.github.com/en/rest/repos/rules)
- A required check's context "must be present on the commit"; a check that never reports blocks the merge, hence the five names
  were verified against a real run before applying. [REST rules](https://docs.github.com/en/rest/repos/rules)

## Auto-merge and merge queue

- Auto-merge "merges a pull request automatically after all required reviews and status checks pass"; the repository setting must
  be on first; anyone with write permission can enable it per PR. On a branch with a merge queue the repository setting does not
  apply and "Merge when ready" is used instead. [Automatically merging a pull request](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request)
- Merge queue: workflows must also trigger on `merge_group`, otherwise the required check is not reported and the merge fails;
  the queue waits for required checks. [Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
- Plan availability of merge queue: UNVERIFIED (the fetched pages did not state it). Decision: no `merge_queue` rule now.
  It needs `merge_group:` added to `checks.yml` first, and the Dependabot automation page says that on a branch using a merge
  queue the built-in token cannot add PRs to the queue (a PAT or GitHub App token is needed).
  [Automating Dependabot](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/automating-dependabot-with-github-actions)
  Auto-merge plus required checks is the queue equivalent: it can be requested at any time and completes only when all required checks are green.
- Consequence of `strict_required_status_checks_policy: true` without a queue: a PR behind `main` must be updated before it can merge
  (Dependabot rebases its own PRs; a human PR needs "Update branch"). A merge queue would remove that chore (follow-up).

## Dependabot

- `dependabot.yml` options used: `groups` (`patterns`, `dependency-type`, `update-types`), `labels` (replace the default labels),
  `directory: /` for GitHub Actions, `schedule.interval`. [Options reference](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference)
- Dependabot-triggered workflows read Dependabot secrets, not Actions secrets. [Automating Dependabot](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/automating-dependabot-with-github-actions)
  Nothing in `checks.yml` uses secrets, so Dependabot PRs run the same five checks.
- Documented auto-merge pattern: workflow on `pull_request`, `if: github.event.pull_request.user.login == 'dependabot[bot]'`,
  `dependabot/fetch-metadata`, `gh pr merge --auto` with `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `contents: write` and
  `pull-requests: write`. [Automating Dependabot](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/automating-dependabot-with-github-actions)
  The repo's file follows it, but skips `version-update:semver-major` (left for the owner) and passes the URL through `env`.
- Events triggered by `GITHUB_TOKEN` do not create new workflow runs, except `workflow_dispatch` and `repository_dispatch` (and
  `pull_request` runs created in an approval-required state). [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)
  A PR opened by a workflow with `GITHUB_TOKEN` would not start the checks, so it could never satisfy required checks. Dependabot opens
  its PRs itself, so this does not affect them; do not add a workflow that opens PRs with `GITHUB_TOKEN`.
- zizmor: the bot condition uses the PR author (`github.event.pull_request.user.login`), not `github.actor`. That choice follows the
  zizmor `bot-conditions` audit, whose docs were not fetched in this pass (UNVERIFIED); the CI zizmor job is the arbiter.

## CodeQL

- Default setup is the GitHub-recommended path, and enabling it disables an existing CodeQL workflow file and blocks API uploads, so a
  repo uses one or the other. [Configuring default setup](https://docs.github.com/en/code-security/code-scanning/enabling-code-scanning/configuring-default-setup-for-code-scanning)
  This repo uses the advanced setup (a workflow) for SHA pinning, explicit permissions and the same review path as other workflows.
- The advanced setup example uses `push`, `pull_request` and `schedule` triggers, `language: javascript-typescript` and `build-mode: none`.
  [Customizing advanced setup](https://docs.github.com/en/code-security/code-scanning/creating-an-advanced-setup-for-code-scanning/customizing-your-advanced-setup-for-code-scanning)
  The page fetched did not list the job permissions (`security-events: write`, `contents: read`, `actions: read`): UNVERIFIED here.
- The exact CodeQL check name is only known after a run on `main`; do not require it before then.

## Applied settings

See `.github/rulesets/main-protection.json`. Zero required approvals: a solo maintainer cannot approve their own PR, so the gate is
the five required checks, not review. No bypass actors, so admins are bound too.
