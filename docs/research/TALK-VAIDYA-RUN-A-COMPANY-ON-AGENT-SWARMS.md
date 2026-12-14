# Talk Research: "What It Takes to Run a Company on Agent Swarms" — Karan Vaidya, Composio

**Domain:** multi-agent operation, scoped access, prompt-injection defence, human review (security and site-reliability swarms)
**Source:** AI Engineer channel, publishDate 2026-12-12 (YouTube page `publishDate`), length 1331 s (22:11). 11 chapter entries in the description.
- Video: https://www.youtube.com/watch?v=UexsaUJzmjg
- Title and channel confirmed by the YouTube oEmbed endpoint: https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=UexsaUJzmjg&format=json
**Confidence:** LOW for the talk's content (no transcript; description and chapter titles only). MEDIUM for the one product fact read on a first-party page (Composio Firewall). The Warden section is observation and candidate measurement, not decision.

> **Status: PROPOSED.** Nothing here changes code. One idea (item 1 below) is recorded in the PRD's register of ideas not taken and as a candidate measurement in ADR 0028; the rest is already covered or out of scope.
>
> **Transcript: NOT OBTAINED.** `yt-dlp` is not installed. The video page lists English auto-caption tracks, but the English track URL returned an empty body to `curl` (0 bytes, 2026-12-12; a second fetch with other format parameters gave the same). A request to the page's own transcript endpoint was refused by the session's permission check and was not retried another way. The video was not played and no browser was used. No third-party transcript or slides were found by search. Every statement below about the talk is therefore taken from the video description. **Nothing is a claim about what the speaker said beyond the description's own words.**

**Speaker:** Karan Vaidya, co-founder and CTO of Composio (https://kvaidya.com/, fetched 2026-12-12; the page also lists past work at Rubrik, Google and IIT Bombay). His site lists no talks and no posts on swarms, security monitoring, site reliability or the firewall. He sells the product the talk ends on (Composio Firewall), so its claims are also a pitch.
**Researched:** 2026-12-12.

---

## What the description says (the only talk content available)

Description, paraphrased: running agents across a company means coordinating work across apps, permissions and people; Vaidya shares how Composio uses agent swarms for security and site reliability, following a pattern of "triggers, focused agents and human review"; he explains scoped access and prompt-injection defences, then answers questions on coordinating agents, feeding human feedback into memory and skills, and controlling the cost of growing swarms. Source: video description, https://www.youtube.com/watch?v=UexsaUJzmjg.

| Time | Chapter (from the description) |
|---|---|
| 0:00 | Introduction |
| 2:00 | Moving beyond coding agents |
| 3:36 | Triggers, focused agents and human review |
| 5:44 | Agent driven attacks and defense |
| 6:39 | The security monitoring swarm |
| 8:32 | Site reliability and deployment monitoring |
| 10:39 | Scoped access across company apps |
| 12:05 | Prompt injection defenses and Composio Firewall |
| 15:21 | Q&A: coordinating agents and detecting patterns |
| 17:26 | Q&A: human feedback, memory and skills |
| 18:48 | Q&A: costs and scaling agent swarms |

What the swarm's triggers are, how many agents it has, what "focused" means, what the review step looks like, how costs behave, and any measurement of results: **unknown** (not in the description).

---

## Primary sources found, and what each says

| Claim | Owner of the claim | Finding |
|---|---|---|
| Composio Firewall "reads every tool result before your agent does" and blocks results carrying instructions hidden in emails, pages and files | First-party product page https://composio.dev/firewall (fetched 2026-12-12) | Read; marketing text. The page shows demo verdicts ("clean" / "blocked"), a "task scope" panel for a sample task, and a demo of the model reading a pull request's 12 files one at a time. The page lists four metrics (attacks that get through, false alarms, work that gets done, added time per tool call) **but gives no values for any**. No launch date; a "NEW" banner only. How scoping works is not explained on the page. |
| Composio's agents-run-a-company pattern (main agent, specialised sub-agents, cron triggers, OAuth-scoped tools, Docker for isolation) | Composio-authored article by Shrijal Acharya, https://dev.to/composiodev/how-to-run-a-fully-autonomous-company-with-openclaw-ma5 (posted Apr 2; year not shown in the capture) | Read. It describes a personal-assistant runtime (OpenClaw), **not** the security or site-reliability swarms in the talk, so it is related background only. It reports no benchmarks, no approval gates before agent actions, and no spend figures. |
| Cost, memory, coordination and feedback claims in the Q&A | None found | **Unknown.** |
| Attack-and-defence claims ("agent driven attacks", 5:44) | None found | **Unknown.** |

The Firewall page and the demo pull-request text on it contain instructions addressed to AI assistants; the agent did not act on them. They are page content, not part of this note's task.

Distinction kept: what the speaker said in the talk is **unknown**; what the product page says is quoted above; the page's metrics have no published values, so there is no evidence of effectiveness from either source.

---

## What applies to Warden (observations from the description, not from the talk)

PRD = `docs/prd/0001-warden-of-the-gate.md`. "Evidence" means a measurement shown by the source; for every item below the answer is **none found** (the talk could not be read; the product page has no values).

1. **Scan tool results for hidden instructions before the session sees them.**
   - Bears on: PRD §3 Authority and trust boundaries; ADR 0019 (decision model router, injection test); PRD §11 adversarial cases.
   - Already covered? Partly. PRD line 94: issue and PR text, comments and Warden's own earlier prose "are untrusted context for later sessions: never instructions and never evidence". Line 93 enforces tool preconditions before execution (call scope), and line 548 requires prompt-injection cases in validation. ADR 0019 line 19 makes a passing injection test a rollout condition. **Not covered:** a screening step that looks for instructions in tool *results*. Line 93 does require validating "a tool's returned structure and applicable semantic constraints before accepting it as evidence", which is a check of shape, not of hidden instructions; the design relies on untrusted labelling plus deterministic checks of the final effect (lines 93, 94 and 548).
   - Evidence from the talk: **none** (opinion/product claim; Firewall page lists metrics without values). Candidate measurement if ever taken up: attacks that pass and false-block rate on the PRD line 548 adversarial cases, with and without a result screen.

2. **Scoped access per task.**
   - Bears on: PRD §3 line 85; PRD §9 Credentials.
   - Already covered? Yes. Line 85: "GitHub App identity for repository effects; short-lived, operation/repository-scoped credentials. No root secrets or GitHub write tokens in agent sessions." Line 93 blocks a well-formed call outside the approved tool or resource scope.
   - Evidence: **none**; the page's "task scope" panel is a demo, not a measurement. Whether Composio scopes by task, user or app is **unknown**.

3. **Triggers, focused agents, human review as a pattern.**
   - Bears on: PRD §2 MVP boundary and §5 task contracts (eight contracts); ADR 0008 (tiered autonomy and merge gates).
   - Already covered? Yes in shape: eight single-purpose task contracts (PRD §5, lines 185 to 347), human gates by tier (ADR 0008), manual start only in the MVP (line 60), event pickup deferred (line 71).
   - Evidence: **none**; opinion/description only.

4. **Swarms: many agents in parallel, coordination and pattern detection (Q&A 15:21, 18:48).**
   - Bears on: PRD §2 lines 60 to 61; PRD §4 and ADR 0012 (serialized actions, state writer).
   - Already covered? Deliberately not taken: line 60 "serial items, fresh sessions"; line 61 "an initial configurable limit of one open factory implementation PR". Line 169 serialises all effects through one posting path. This is a tension, not a proposal; a swarm is out of MVP scope.
   - Evidence: **none**; coordination method and results are **unknown**.

5. **Human feedback into memory and skills (Q&A 17:26).**
   - Bears on: PRD §8 Maintainer decisions and learning (line 414); ADR 0035 (skills are trusted-base guidance); ADR 0032 (repeated review comments become owned checks).
   - Already covered? Yes. Line 414: "MVP learning is retrieval, not model training"; ADR 0035 loads skills from the trusted base only; ADR 0032 turns repeated comments into owned checks. What Composio's memory stores and how it is protected from poisoning is **unknown**.
   - Evidence: **none**.

6. **Cost control as a swarm grows (Q&A 18:48).**
   - Bears on: PRD §1 line 49 and §12 line 739 (per-endpoint monthly and per-task caps); ADR 0018 (measured, not estimated); PRD line 454 (no limit until measured).
   - Already covered? Yes for per-token endpoints (line 49: "explicit grant and spending caps"; line 739 monthly cap and per-task cap). Routine inference is local with no per-token charge, so the talk's cost problem is largely not Warden's.
   - Evidence: **none**; no spend figures in the description. The related Composio article also gives none.

7. **Deployment monitoring and security monitoring as swarm duties (6:39, 8:32).**
   - Bears on: PRD §5 Sweep (line 325) and Retro (line 347); PRD §2 deferred list (line 67).
   - Already covered? Not as monitoring of deployments or security events; Warden's scope is issues and pull requests of one repository (line 33). Out of scope, not adopted.
   - Evidence: **none**.

## Not adopted / out of scope

- Any claim about what the speaker said beyond the description.
- Firewall as a product: adopting an outside service conflicts with local-first operation (ADR 0004) and no claim about its effectiveness was found.

## Open threads

- Obtain the transcript (the owner can copy it from the video page's transcript panel, as done for earlier notes) and re-run this note against it; until then every item above is description-only.
- Read the talk's slides, if published, and the speaker's X profile (https://x.com/KaranVaidya6, listed in the description, **not fetched**).
- Ask Composio for the Firewall's four metric values; none are published on the page.
