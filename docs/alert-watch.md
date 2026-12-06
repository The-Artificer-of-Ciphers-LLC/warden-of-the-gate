# Alert watch: one issue per security or quality alert

Alerts in the Security tab are easy to miss. The workflow `.github/workflows/alert-watch.yml` (script:
`.github/scripts/alert-watch.sh`) opens one GitHub issue for every open alert that has no issue yet, so the team can assign,
label and close it like any other work.

## What it covers

| Alert type | Covered | Why |
| --- | --- | --- |
| Code scanning (CodeQL security and quality rules) | Yes | The built-in token's `security-events: read` lists code scanning alerts. |
| Dependabot alerts | Yes | The App token's `vulnerability-alerts: read` reads Dependabot alerts. |
| Secret scanning alerts | Yes | The App token's `secret-scanning-alerts: read` reads them; the `GITHUB_TOKEN` cannot. See below. |

Sources (GitHub docs, read 2026-12-05):

- Permission keys and what they allow: [Workflow syntax, `permissions`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions)
  (`security-events`: "Work with GitHub code scanning alerts", `read` lists them; `vulnerability-alerts`: "Read Dependabot alerts", only `read` and
  `none`; "Secret scanning alerts cannot be read with this permission and require a GitHub App or a personal access token").
- Endpoints: `GET /repos/{owner}/{repo}/code-scanning/alerts`, `GET /repos/{owner}/{repo}/dependabot/alerts`,
  `GET /repos/{owner}/{repo}/secret-scanning/alerts` (the last needs repository admin access for a user token, and a GitHub App needs
  the "Secret scanning alerts" read permission; see [Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps)).
  All three accept `per_page` up to 100 and paginate with the `Link` header; the workflow follows every page.
- Events: "Events that trigger workflows" lists no event for `code_scanning_alert`, `dependabot_alert` or `secret_scanning_alert`, so the workflow
  cannot be triggered by an alert being created.

### Token and secret scanning

The workflow mints an installation token from the organization-owned App `taoc-dependabot-updater` (the same App and the same `APP_ID` organization
variable, which holds the Client ID, and `APP_PRIVATE_KEY` secret as `dependabot-keep-current`) with `actions/create-github-app-token`, asking for exactly
`vulnerability-alerts: read` and `secret-scanning-alerts: read`, which the install already has. Issues and code scanning use the built-in `GITHUB_TOKEN`
(`issues: write`, `security-events: read`). If the install lacked a requested permission the token step would fail and the run would be red. An issue for a secret scanning alert carries only the alert URL, the
secret type, its validity and the leak flag, never the `secret` field the API returns. Alerts that already existed when this was added get an issue on the first run.

## When it runs

On a schedule (every six hours), on every push to `main`, and by hand (Actions, `alert-watch`, Run workflow). There is no run "after CodeQL
finishes": a `workflow_run` trigger is flagged `dangerous-triggers` by zizmor, which is a required check here. An alert raised by a push to `main`
becomes an issue at the next scheduled run at the latest. Scheduled workflows in a public repository are disabled after 60 days without repository
activity; re-enable it in Actions if that happens.

## Behaviour

- **One issue per alert.** Title `Code scanning #3 (high): js/redos in path/to/file.ts` or `Dependabot #7 (high): package (GHSA-...)`. The body has the
  alert link, rule id, severity, file and line, ref and commit, the rule description and the alert message (code scanning), or the advisory,
  package, range and manifest (Dependabot). It never contains a secret. `@` in free text is neutralised so an alert cannot notify anyone.
- **Dedupe key.** The first line of every issue body is a hidden comment `<!-- alert-watch:KIND:NUMBER -->`, for example
  `<!-- alert-watch:code-scanning:3 -->`. Each run reads every open and closed issue (all pages) and creates an issue only for an alert whose key
  appears in none of them. A closed issue is therefore never recreated for the same alert, and a re-run never duplicates. Do not delete the first
  line of an issue body, or the next run opens a new issue for that alert.
- **Labels.** `alert-watch` on every issue; `security` or `code-quality` for code scanning (a rule with a security severity or the `security` tag is
  security, anything else is quality); `security` and `dependencies` for Dependabot. A missing label is created; if that fails, the issue is created
  without it and a warning is logged.
- **An alert that is later fixed or dismissed.** The workflow adds one comment to the still-open issue saying the alert is no longer open and its state.
  It does not close the issue: a person reviews and closes it. A closed issue is left alone. If a fixed alert reopens, no new issue is made; reopen
  the old one by hand.
- **Failure.** If a kind cannot be listed (for example the token lacks the permission), the run logs an error, still processes the other kind, and ends
  red so it is noticed. Nothing is skipped silently.
- **No limits.** No cap on pages, alerts or issues. 100 is the platform's page size, not a limit; there is no timeout or retry setting. The job runs
  one at a time (`concurrency`), a running job is never cancelled.
- **Scope.** Code scanning alerts are those on the default branch (the API default); alerts that exist only on a pull request are not listed.

## Try it without creating anything

`DRY_RUN=1 REPO=The-Artificer-of-Ciphers-LLC/warden-of-the-gate .github/scripts/alert-watch.sh` (needs a logged-in `gh`, read-only) prints every issue it
would create and every comment it would add.
