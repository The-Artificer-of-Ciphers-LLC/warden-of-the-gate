# Keeping Dependabot PRs current

`main` requires branches to be up to date. Auto-merge never updates a branch, so after each merge to `main` the other armed
Dependabot PRs go behind and stall. The workflow `.github/workflows/dependabot-keep-current.yml` fixes that: after each push to
`main` (and every six hours, and on demand) it updates one armed Dependabot PR that is behind, so its checks run again and
auto-merge can finish. It never merges, and it ignores PRs whose auto-merge is not armed (major-version bumps).

It needs a GitHub App token, because a branch update made with the default `GITHUB_TOKEN` starts no workflows and the required
checks would never run on it. The workflow does nothing, and does not fail, until the two secrets below exist. Research and
sources: [Dependabot auto-merge stall fix](research/DEPENDABOT-AUTOMERGE-STALL-FIX.md).

## One-time setup (the repository owner)

1. Create a GitHub App on the organization (Settings, Developer settings, GitHub Apps, New GitHub App). Name it for example
   `warden-dependabot-updater`. Turn Webhook off. Repository permissions: **Contents: Read and write**, **Pull requests: Read and
   write**, **Metadata: Read-only** (automatic). Nothing else. Install it on this repository for now; add repositories to the install when you reuse it.
2. Generate a private key for the App and download the `.pem` file.
3. Add one **organization** Actions secret and one variable so any repository in the organization can reuse the App (organization Settings, Secrets and
   variables, Actions): the secret `APP_PRIVATE_KEY` (the full contents of the `.pem`
   file). Set repository access to **Selected repositories** and select `warden-of-the-gate` (add other repositories later as you reuse
   it), not All repositories: the key can write to every repository the App is installed on, so keep the install and the secret access
   lists the same. Add the App's **Client ID** (not the numeric App ID; the token action's README names `client-id` as the input to use and calls `app-id` legacy) as an organization **variable** named `APP_ID` (it holds the Client ID, not the numeric ID) (Variables tab, same page, repository access Selected repositories, `warden-of-the-gate`). A Client ID is not a secret, so it is a variable. The workflow reads `vars.APP_ID` and `secrets.APP_PRIVATE_KEY`. An older `APP_ID` secret of the same name is no longer read; delete it so the name is not confusing.
4. Enable the workflow if it is disabled (Actions, `dependabot-keep-current`, Enable workflow), then run it once by hand.

Do not paste the key anywhere else. If the key leaks, delete it in the App settings and generate a new one.

## Behaviour to expect

- One PR is updated per run. N behind PRs need N merge-then-update rounds, because each merge makes the others behind again.
  A merge queue removes that; it also needs this App.
- A PR with a merge conflict cannot be updated by this workflow. Dependabot rebases conflicted PRs itself.
- The App token's pushes run `pull_request` workflows, including the required checks and CodeQL.
