# W-25 workflow-run approval: what is proven and what is not (2026-12-06)

Code: `packages/warden/src/review/run-approval.ts`; tests `packages/warden/test/run-approval.test.ts` (offline, simulated store).

## Proven offline

- A run waiting at the reviewed head is approved and recorded with that head SHA.
- A run at any other head (including after a push between listing and approval) is left alone and reported.
- A pull request touching any `HUMAN_GATE_PATHS` entry (workflows, policy, maintainer files, agent instruction files; a rename out of such a path counts) never gets a run approved.
- Unreadable, not-waiting, refused and unsupported cases are reported, never read as approval.

## Live probe on `warden-p0-sandbox` (the owner's `gh` token, not the App)

- `GET /actions/runs?status=action_required` returned `total_count` 0: no run is waiting.
- `POST /actions/runs/47612763489/approve` on a finished run: HTTP 403 "This workflow run is not waiting for approval". The endpoint is reachable and answers with a state error, not a permission error.
- `GET /actions/permissions/fork-pr-contributor-approval`: HTTP 422 "Fork PR approval is not allowed for private repositories." The sandbox is private, so it cannot hold a fork run for approval.

## Not proven: the App approving a real waiting run

1. The sandbox is private, and GitHub documents the endpoint for a first-time contributor's pull request from a public fork. No run can be held there.
2. The recorded App `warden-p0-sandbox-app` has Issues write, Metadata read and Actions read (`proof/inbox/FINDINGS.md`); approving needs more, and widening App permissions is an owner action (MVP plan D5).
