# Live proof for W-47 (#107): branch rules and merged-scope issue resolution

Run 2026-12-06 against `The-Artificer-of-Ciphers-LLC/warden-p0-sandbox` only (temporary branches `live107/*`, one ruleset, one classic protection, three issues and five pull requests, all removed or closed afterwards). Credential: the owner's `gh` token. Nothing was written to `warden-of-the-gate`; there the App token (`warden-alpha`) was used for GET requests only.

## Reads (`live107-pulls.ts`, `HttpStore.getPull` on slash-named branches)
| Case | Observed |
|---|---|
| Classic protection on `live107/classic` (200 body) | `required_approving_review_count` 1, checks `ci/legacy` and `build`, strict true; `readBranchRules` gives approvals 1, both checks, strict |
| Branch name with a slash | `rules/branches/live107%2Frs`, `branches/live107%2Fclassic/protection` and `compare/live107%2Fclassic...{sha}` all resolved (an unencoded slash would address a different path) |
| `behind_by` | head behind its base by one commit: `behindBase` true; head on the current base: false |
| Ruleset on `live107/rs` | `pull_request` rule with `required_approving_review_count` 2 and `required_status_checks` `build`, strict: parsed |
| Unprotected branch | 404 `Branch not protected` read as no protection |
| Legacy commit status | `POST statuses` context `ci/legacy` state success appears in `checks` as `ci/legacy` passing, and satisfies the classic required context |

## Permissions (read-only requests on `warden-of-the-gate`, App token without and with Administration)
| Request | Without Administration | With Administration |
|---|---|---|
| `GET branches/main/protection` | 403 `Resource not accessible by integration`, header `x-accepted-github-permissions: administration=read` | 404 `Branch not protected` |
| `GET rules/branches/main` | 200 (`metadata=read`) | 200 |
| `GET branches/main` | 200, `protection.enabled` false | 200, same |
| `GET compare/main...main` | 200 (`contents=read`) | 200 |
| `GET commits/main/statuses` | 200 (`statuses=read`; the repository is public) | 200 |

Anonymous `GET branches/{default}` on `cli/cli`, `nodejs/node` and `microsoft/vscode` shows `protection.enabled: true` while `.../protection` answers 401: a reader without Administration can still tell that classic protection exists. The code uses this: no classic protection reads as none; classic protection that cannot be read is an error naming Administration: read.

## mark-merged (`live107-merge.ts`: a real `Writer` over `HttpStore`, an inbox, ledgers on PRs #236 and #237 and issue #233, both linked to the issue)
1. Merge request for #236 (part one), applied: PR merged on GitHub, issue #233 stays open (`state=open`): the other part, #237, is still open.
2. Merge request for #237 (part two), applied: PR merged, issue #233 `state=closed`.
