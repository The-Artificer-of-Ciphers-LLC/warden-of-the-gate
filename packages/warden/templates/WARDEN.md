# How Warden works in this repository

Warden is automation the maintainers of {{repository}} run on issues and pull requests. It follows rules the maintainers wrote. Each Warden comment says whether it is an automated notice or an AI-assisted note drafted by a model. A maintainer decides anything that matters; Warden's reviews are comments, not approvals.

## Reach a human

To reach a human maintainer: {{contact}}.

## The clocks

Dates in Warden's comments are in UTC.

| What is waiting | What happens |
| --- | --- |
| A reply from a pull request's author after a review | A reminder at {{nudge1}} hours and at {{nudge2}} hours. The pull request is closed after {{closeDays}} days without a comment from the author. |
| Steps to reproduce, asked of an issue's reporter | The issue is closed after {{reproductionDays}} days without them. |
| Other information asked of an issue's reporter | The issue is closed after {{otherInfoDays}} days without it. |
| A claimed issue | The claim is released {{deliveryHours}} hours after it was made if no complete pull request has arrived. The issue stays open for others. |
| Fixes asked for by a blocking review | They are due {{fixWindowHours}} hours after the review. The pull request is closed if they have not arrived, and the issue it fixes stays open. |

A reminder says what is still owed and the date the item closes. A closing comment says why, and how to come back: a closed pull request can be reopened or replaced by a new one, and a maintainer can reopen a closed issue once the missing information is there.

Warden does not close a pull request that has not been reviewed, an issue the maintainers confirmed, an item that is waiting on a maintainer, or an item labelled `{{keepOpen}}`.

{{drafts}}

## Appeal or ask for more time

- Comment on the item and say what is needed. A comment from the author restarts the reply clock.
- To stop the clocks on an item, ask a maintainer to add the `{{keepOpen}}` label.
- If Warden got something wrong, say so in a comment and ask for a maintainer. A maintainer can overrule anything Warden did.
