# Video and article: Sewell, "How we cut our agent loop costs by 90%"

**Domain:** what a repeating agent loop really costs when the provider charges differently for new, stored and re-read tokens, and what the next run should be given.
**Researched:** 2027-01-01, against `main` at `cf27c67`, at the owner's request ("Do the same for https://youtu.be/Til3_L_Wbag").
**Confidence:** HIGH that the video and the article say what is recorded here (both read whole). MEDIUM for his figures: they are real usage data, from one person's accounts, and he offers a tool that does what he recommends. HIGH for the provider prices and for Warden's code, which were read at the source.

## Source

| Item | Fact |
|---|---|
| Video | https://www.youtube.com/watch?v=Til3_L_Wbag, Steve Sewell (Builder.io), 12:10, published 2026-12-31. The transcript carries no timestamps and isn't stored here |
| Article | [The hidden cost of agentic loops](https://agent-native.com/articles/the-hidden-cost-of-agentic-loops/), 2026-12-30. More exact than the video; figures below are from it unless marked |
| Prices | [Anthropic](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) and [OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching.md), read 2027-01-01 |

## What he says

1. **Storing the prompt was the bill.** In one Claude loop, 90% of the cost was cache writes. Input, output and cache reads together were 10%. Over his whole week, cache writes were a little over 40%. In another conversation, cache **reads** were over 60%.
2. **A loop that keeps its conversation pays for its history** on every later step, and again in full once the stored copy has expired. After a gap of an hour or more, the median next request cost 21 times as much.
3. **Starting fresh is not cheaper by itself.** Three loops were switched to a new session each run, and the median cost per run went up on all three. In one, tokens fell by 58% and cost rose by 33%, because each run had to find its information again.
4. **What the new session is given decides the cost.** Handing one loop the finished list of 49 conversations, instead of the file it had to work the list out from, cut the cost of getting started by 68%. It picked the right conversations in all 42 tries either way.
5. **A handoff should name its fields.** In one debugging test, "a short summary" lost details. Asking for the exact cause, the fixes already ruled out and the test that would prove the fix kept everything he checked.
6. **Automatic summarizing doesn't solve it.** The median went from 365,000 tokens to 87,000. A low limit caused ten summaries in seven minutes.

**The 90% in the title is not a measured saving.** It is the share of one loop's cost that went to cache writes, and that loop already started fresh every run. The savings he measured are the 68% above, and 65% against summarizing in one debugging test.

## What the providers charge

Each figure is a multiple of the ordinary input price.

| | Store for a short time | Store for longer | Read again |
|---|---|---|---|
| Anthropic | 1.25 (5 minutes, the default) | 2 (1 hour) | 0.1; 0.05 on Opus 5.6 and Sonnet 5.6; 0.025 on Fable 5.2 |
| OpenAI, GPT-5.6 and later | 1.25 (30 minutes, the default) | 2.5 (12 hours) | 0.1; 0.05 on some models |

So on Opus 5.6 one hour's storage costs 40 times a read, as he says. Claude Code asks for the hour only on a subscription, within the plan's usage; otherwise it gets 5 minutes ([Claude Code](https://code.claude.com/docs/en/prompt-caching)). On mlx-serve there is no charge for any of this. There, a re-read saves computing.

## Set against Warden

| Point | Warden today |
|---|---|
| A loop that wakes up and carries its history (1, 2) | **Doesn't exist.** Every task and every fix turn is a new session ([`opencode.ts`](../../packages/warden/src/runner/opencode.ts), "one fresh serial session per call"). Waiting for CI, people and deadlines is done by Actions with no model, so a check that finds nothing costs no tokens ([ADR 0012](../adr/0012-serialized-actions-state-writer.md), [ADR 0026](../adr/0026-external-dispatch-for-sweep.md)) |
| The list is handed over by code (4) | **Covered.** The scan takes the queue from the ledger. His result doesn't carry over to code context: an orientation block made no difference on Triage, and a prefetched pack did worse ([ADR 0028](../adr/0028-output-rules-written-once-and-checked.md), [ADR 0013](../adr/0013-code-lookup.md)) |
| Summarizing (6) | **Hardly arises.** OpenCode's own summarizing stays on in live runs (replay can turn it off), but a session ends with its task and the configured window is 1,048,576 tokens |
| Knowing what was spent (1, 3) | **Gap.** See finding 1 |
| The next session knows what was ruled out (5) | **Gap.** See finding 2 |

### Finding 1: Warden can't say how many tokens a session used

Read in the code; nothing was run.

- A session record keeps the largest single request and the **last** turn ([`session-record.ts`](../../packages/warden/src/runner/session-record.ts)). It keeps no total, so the cost side of every comparison is turns, tool calls and wall time ([`model-scorecard.ts`](../../packages/warden/src/metrics/model-scorecard.ts) line 19; `warden status` prints "tokens not measured"). [ADR 0048](../adr/0048-code-coordinates-and-an-added-agent-must-win-at-the-same-budget.md) and [ADR 0044](../adr/0044-every-part-must-beat-its-absence-on-replay.md) ask for "the same tokens on both sides". Today nobody could check that.
- **The input figure leaves out what came from the cache.** Warden reads `tokens.input` (`opencode.ts` lines 367, 368 and 390). In OpenCode that field is the part of the prompt that was *not* cached; the rest is in `tokens.cache.read` and `tokens.cache.write` ([source, v2.4.1](https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/session/usage.ts), the version the December replays used; the same in v2.4.5). mlx-serve says its replies always carry the cached count ([its API page](https://github.com/ddalcu/mlx-serve/blob/main/docs/api.md), read today; not checked for the December version).
- **What follows if so.** "Largest input tokens in one request" in seven December reports is the largest *uncached* part, and the real prompts were larger. PRD §9 wants limits set from those figures. The optional window guard compares the same number with the whole window, so it would fire late or never. It is off by default.
- **It can be checked without a model.** The replay traces on the owner's Mac keep each session's whole message list, as OpenCode returned it. If it holds the `cache` fields, past runs can be counted again.

### Finding 2: a fix turn doesn't know what the turns before it tried

Every fix turn is a new session that gets the issue, the frozen tests, the failing output and the workspace as the last turn left it ([`slice.ts`](../../packages/warden/src/implement/slice.ts) lines 302 and 303). The prompt asks each session to "hand off the diagnosis, ruled-out causes and remaining uncertainty". Nothing passes that on to the next fix turn. It goes into the pull request.

This also corrects the amendment of 2026-12-27 to [ADR 0016](../adr/0016-verification-loop-and-test-quality-evidence.md). It proposes a fresh session, "and none of the earlier conversation", as a new thing to try when the loop repeats. An ordinary next turn is already that.

## What Warden takes

All proposed. None adds a gate, a limit or a schedule, and none is judged on time.

| # | Point | Where |
|---|---|---|
| 1 | Record a session's total tokens in five kinds: new input, cache reads, cache writes, output and reasoning. The largest request counts the whole prompt | Amendment to [ADR 0018](../adr/0018-measured-not-estimated.md); PRD §9, §11 |
| 2 | "The same budget" means the same cost, not the same token count | Amendment to ADR 0048 |
| 3 | A spending cap counts every kind the provider charges for, in money | Amendment to [ADR 0007](../adr/0007-local-first-model-pool.md). The unit is the owner's question (PRD §12) |
| 4 | What earlier fix turns tried, handed to the next one, as a replay arm | Amendment to ADR 0016; PRD §5 |

## Not taken

- **A state file that the agent writes for its next run.** Warden's state is in the ledger, written by code from checked results. A note by a session is that session's claim (PRD §3).
- **Keeping a conversation alive so that its cache stays valid.** That is paying to avoid a cost Warden doesn't have.
- **A size limit on the handoff** ("under 10 lines"). Nobody has measured one.
- **Choosing a longer storage time.** No live per-token endpoint is registered yet. It is a setting to measure when one is.
- **His tool,** a modified desktop app. Warden's sessions run unattended.
