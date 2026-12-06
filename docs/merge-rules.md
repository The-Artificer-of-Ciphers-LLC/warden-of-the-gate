# Merge rules Warden reads before a pull request is eligible

Reference for W-47 (#107, PRD section 5 P4). Warden reads the base branch's own requirements through `HttpStore.getPull` and applies them on top of `warden.yml` in the writer's merge decision (`writer/reduce.ts` `mergeRequest`, `merge/gates.ts` `evaluateMerge`). The stricter reading always wins. Live evidence: `proof/p4-merge-rules/RESULTS.md`.

| Source | Request | Credential permission |
|---|---|---|
| Rulesets | `GET /repos/{r}/rules/branches/{base}` | Metadata: read |
| Classic protection | `GET /repos/{r}/branches/{base}/protection` | Administration: read |
| Whether classic protection exists | `GET /repos/{r}/branches/{base}` (`protection.enabled`) | Contents: read |
| Check runs | `GET /repos/{r}/commits/{sha}/check-runs` | Checks: read |
| Legacy commit statuses | `GET /repos/{r}/commits/{sha}/statuses` | Commit statuses: read |
| Behind the base | `GET /repos/{r}/compare/{base}...{sha}` (`behind_by`) | Contents: read |

Branch names are URL-encoded (`release/1.x` is `release%2F1.x`).

## Rules that cannot be fetched

Rules that were requested and could not be read or parsed reject the merge request as `merge-branch-rules-unreadable:<why>`; the writer never falls back to `warden.yml` alone (PRD: branch rules are never bypassed). Rules the store did not request at all (a simulated backend) leave the `warden.yml` policy in force.

- A 401 or 403 on the protection read: if `GET /branches/{base}` shows `protection.enabled: false`, there is no classic protection; if it shows `true`, the reason names the missing permission (Administration: read); if it cannot be read either, the reason names the permission.
- A review requirement (classic or ruleset) with no usable `required_approving_review_count` is unreadable. GitHub always returns the count, so its absence or a null means the response is not one Warden understands; it never reads as zero approvals.
- A required check name is matched against check runs and legacy commit statuses at the head; when both report the name the stricter state counts. If the statuses cannot be read, a required check with no result waits and its reason names Commit statuses: read.

## When a linked issue is resolved

After GitHub confirms the merge, the writer closes the issues the pull request's ledger links, unless the change is partly merged. A change is partly merged, and the issue stays open with the reason, when GitHub does not show the pull request merged at the head the review and approval were bound to (the merged scope is not the verified scope), or when another pull request linked to the same issue (the issue's own ledger lists them) is still open. A linked pull request that was closed unmerged (a replaced one) is not a part still to come. A failed read of a sibling pull request retries the effect; it never reads as "no other part".
