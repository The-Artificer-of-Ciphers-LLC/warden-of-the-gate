# Video 4P4T9fvAsmA: Pinner (Exa), "What Your AI Doesn't Know: The Latest Trends in Agent Searches"

**Confidence:** HIGH that the talk says what is recorded here (full machine-made transcript read from two copies that agree). LOW as evidence for Warden: the talk is a vendor talk about web search for agents, and every number is Exa's own, on Exa's own benchmark. Warden does not use web search today.

**Researched:** 2026-12-11 by the agent. The agent did not play the video and used no browser.

## Source

| Item | Fact |
|---|---|
| Title | "What Your AI Doesn't Know: The Latest Trends in Agent Searches", Jeffrey Pinner, Exa |
| Speaker | Jeff Pinner, who says he is the CTO of Exa. |
| Channel and date | AI Engineer, posted 2026-12-10, 11:52 long. |
| Video | https://www.youtube.com/watch?v=4P4T9fvAsmA |
| Talk | AI Engineer CODE 2026, main stage, 2026-11-12 (https://ai.engineer/code/2026/talks/jeffrey-pinner). The event page says the livestream recording ran from 2:59:08 to 3:10:32 on Day 2. |
| Where the text came from | Not a caption download from YouTube. The agent read the full text through Exa's page reader on the video URL (the description and a "Transcript" section), and a second copy of the same talk at https://ai.engineer/api/code/reading-download/transcripts/jeffrey-pinner.md. That second file is a transcript of the livestream recording (video id y9JtCCZP2MQ), with times. |
| Match check | Both copies carry the same opening words, the same speaker name and the same figures (9, 28, 56, 16x, 860,000, 1.3 billion). |
| Transcript quality | Machine-made. One slip is clear: the first copy says "X" where the second says "Exa". |
| Not seen | The slides and charts. Only the event page's description of the final chart was read. |
| Timestamps | The first copy gives chapters from the video description. The second gives times on the livestream clock; the agent converts them here to talk time by subtracting 2:59:08. |

The transcript is not stored in the repository.

## What the speaker says

Times are talk time (chapters from the video description, 0:00 to 11:52).

1. **Agent search is growing fast (0:00).** Exa went from about 12.5 million requests a month two years ago to a little over 1.3 billion in October 2026. He says OpenAI announced that ChatGPT handles about a fifth of Google's search volume, and that agents are about half of web traffic. **Speaker's claim**; none was checked.
2. **Model knowledge is always old (1:28).** Models take two to five months from training cutoff to launch, then run a few months more, so about four to eight months out of date. Libraries, APIs, prices and rules change in that time. **Speaker's claim** as a general figure. The structure (a gap between cutoff and use) is plain; the months are his.
3. **Training data is a small part of the web (about 2:00).** He says the largest models train on about 50 trillion tokens, the whole web is about 3,100 trillion, and the indexed web about 510 trillion. **Speaker's claim**; no source given.
4. **ATLAS (3:31).** Exa's benchmark. The agent finds entities that meet conditions, then fills in facts about each. A row counts only if every fact is right. He says a model with no search scores about 9%, and that success falls as the facts get newer. **Checked in part** against Exa's own post (below).
5. **Agents search in full sentences (5:26).** He says people type about three words into Google, up from two six years ago, and that the mean Exa query is about 12 words, with about 10% at 17 words or more. The extra words carry constraints such as versions, dates and places. **Speaker's claim**, on Exa's own traffic.
6. **Keyword search fails on such queries (5:26).** He shows one real Exa query where keyword retrieval returned results that broke a stated condition (one result was in the wrong country). **Speaker's claim**; one example.
7. **Much knowledge is behind paywalls (about 6:00).** News, people data, financial data and research. **Speaker's claim.**
8. **Raw pages waste tokens (about 6:00).** He says an agent that makes 10 searches and reads 5 pages each, at about 16K of raw HTML a page, spends about 860,000 tokens on reading results. **Speaker's claim.** The two numbers do not multiply out on their own: 10 x 5 x 16K is 800,000, so the 860,000 may use a different page count or size. Unknown.
9. **Keyword search lifts ATLAS to about 28% (6:28).** Rows still come back incomplete or wrong. **Speaker's claim**, no source for the number.
10. **Exa's answer (8:00 to 9:38).** Embed pages and queries in one vector space and match by nearest neighbour; add partner data and a knowledge graph behind one API; he says the crawl runs at up to a million pages a second with about three minutes from crawl to index. **Speaker's claim.**
11. **Return answer excerpts, not pages (9:38).** His example: the page for the Nobel Prize in lithium-ion batteries gives thousands of characters; the excerpt that grounds the answer is about 500, so about 16 times fewer tokens. **Speaker's claim.** He adds that the excerpt must depend on the query.
12. **Result (10:31).** About 9% closed-book to about 56% with semantic retrieval, extraction and extended knowledge, "about 5x", and about 28% lower cost. **Speaker's claim.** See the conflict below.
13. **Takeaway (end).** Model reasoning is roughly fixed in the short term; the harness (what knowledge it can reach) is where much of the gain is.

## Checked against a primary source, and what is only the speaker's claim

| Claim | Status |
|---|---|
| ATLAS exists and scores whole rows only | **Checked**: [Exa, "ATLAS"](https://exa.ai/blog/atlas-benchmark), published 2026-10-08. It has 547 tasks, scores row F1 (a row is correct only if every cell is), and says the best system reached 0.66 row F1 at $8.92 and 18 minutes a task. It is Exa's own benchmark. |
| Closed-book score about 9% | **Not confirmed.** The post gives no number for closed-book or keyword search (closed-book appears only in a figure). It does say that about 9% of ATLAS tasks were recalled by at least one of three closed-book frontier models. That is a different quantity from a score. The agent cannot say whether the talk's 9% is the same number. |
| Keyword search 28% | **Speaker's claim.** Not in the post. |
| Semantic 56% (talk) versus 45% (event page) | **Conflict.** The transcript says "about 56%". The event page's reading of the final chart says semantic search 45%, keyword 28%, closed-book 9%, and labels +56% as the gain over keyword search. The agent did not see the chart. Which one is right is **unknown**. The event page also warns that the compared setups differ in more than one part, so the gain cannot be put on one change. |
| ATLAS tasks and grader are public | **No, not yet** as of the post: it says release is planned "in the coming weeks". The agent did not check whether that happened. |
| 28% lower cost, 16x fewer tokens, query-length and traffic figures, 4 to 8 months stale, 50/510/3,100 trillion tokens, OpenAI and agent-traffic share | **Speaker's claim** only. No primary source was opened. |
| Hidden-result test | The ATLAS post says that with the top 7 of 10 results hidden the searcher lost about half its ATLAS score, against 81 to 89% kept on three other benchmarks. This is in the post, not the talk, and is Exa's. It supports that ATLAS depends on search quality, which is what Exa sells. |

## What it means for Warden

Warden's sessions have no web search. The PRD (section on the sandbox) allows no unrestricted network, and any allowed access must be explicit and bounded. [ADR 0004](../adr/0004-local-first-open-harness-runtime.md) keeps the local-first boundary. The shortlist in [MCP-CANDIDATES-FOR-WARDEN](MCP-CANDIDATES-FOR-WARDEN.md) rejected the hosted Context7 docs service because queries leave the machine. Nothing in this talk changes those rules.

1. **Stale model knowledge is a real gap for dependency and API work, but the talk does not measure it for code review.** The structure is plain: a local model's training stops before the repository's newest library versions. The talk's months and its ATLAS numbers are about research tables, not pull-request review. Warden has no measurement of this gap yet. A proposal, not a finding: when replay cases include a dependency or API change newer than the model's cutoff, record that fact on the case, so the gap can be measured (ADR 0018, measured not estimated).
2. **A knowledge tool would join by replay, like any other tool.** If the maintainer ever wants a documentation or search tool, [ADR 0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md) already gives the route: record it in the tool surface and compare with and without on replay. The talk gives no evidence that any such tool helps a small local model on Warden's tasks. Its result is for Exa's own agents on Exa's own benchmark.
3. **Egress is the cost, and it is a boundary decision.** Any search tool sends query text off the machine. Review and Triage queries are built from repository content. This is the reason Context7 was rejected. The talk does not address it. An owner decision, not an agent one.
4. **Excerpt, not whole page: partly echoed, partly contradicted by Warden's own data.** The talk claims a short, query-matched excerpt beats raw pages on tokens. Warden's [ADR 0013](../adr/0013-code-lookup.md) measured a lookup pack as worse than no pack (2 of 14 known defects found with it, 6 of 14 without). So excerpting by itself is not shown to help here. The PRD rule that the reviewer always has the whole changed file stays; the talk is about outside web pages, not the changed file.
5. **Token cost and the unmeasured-limit rule.** The talk's token figures are a reason to measure what each tool result costs a session, not a reason to add a cap. No limit is proposed.
6. **How to read vendor benchmarks.** The 9, 28 and 56 figures are self-reported, on a benchmark whose data was not yet public, with setups that differ in several parts. They match Warden's rule that its own claims need its own replay. The agent uses them as a pointer, not as evidence.

## Not done or not known

- The video was not played; the slides and the final chart were not seen.
- The 56% versus 45% conflict is not resolved.
- None of the speaker-only numbers has a primary source.
- Whether the ATLAS data has since been released was not checked.
