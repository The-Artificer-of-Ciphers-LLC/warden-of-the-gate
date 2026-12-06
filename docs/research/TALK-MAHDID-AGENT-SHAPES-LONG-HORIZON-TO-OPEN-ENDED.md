# Talk Research: "Agent Shapes: From Long-Horizon to Open-Ended" — Yacine Mahdid

**Source:** AI Engineer YouTube channel, uploaded 2026-12-05, length 1:00:23 (3,623 s) per the video's metadata; 3,297 views when read. The event is not named in the metadata or description, so none is claimed. The talk is a literature tour with live audience questions.
- Video: https://www.youtube.com/watch?v=QMtY2ZVLyUY
- Transcript: YouTube's auto-generated English captions, read in full on 2026-12-05. Not saved in the repo. The captions garble some names and model versions (the speaker's "Fable 5.2", "Astra", "Permitted" are as captioned), so figures tied to a named model are not relied on. Timestamps below are the caption times, rounded to the half minute; the speaker's own chapter list matches them.

**Speaker:** Yacine Mahdid, runs a small consultancy (named DataDome in the captions, datadom.co in the description) that deploys agents in manufacturing plants, and teaches AI online. Every field example is his own or a client's, told without data.
**Researched:** 2026-12-05.
**Confidence:** HIGH for what the talk says. HIGH for the checked paper and vendor facts below (abstracts and vendor pages read; full papers were not read, except where a table is quoted). LOW for every field example (plant diagnostics, quoting, video editing): self-reported, no numbers beyond percentages said aloud. MEDIUM for relevance to Warden: a research survey, not a code-review study.

> **Status: PROPOSED.** One proposal is applied to ADR 0018 and one sentence to the PRD (section 11, marked **[Y]**); see "Proposed changes". Everything else in the talk is already covered or does not apply.

---

## Why this talk matters to Warden now

It sorts the 2026 agent literature into eight "shapes" (compaction, externalized context, code as the tool interface, a self-editing harness, sandbox boundaries, orchestrator and workers, agent-to-agent communication, brute-force autoresearch), then lists where agents still fail (cheating, giving up, unchecked work) and says the next gain is an outer loop that turns traces and outcomes into harness changes. Warden does not build the inner loop (ADR 0004, 0006), so the shapes themselves are background. Three things bear on Warden: the sandbox and reward-hacking evidence (it supports ADR 0014), the multi-agent "verifiers accept each other's work" study (it bears on what a Warden reviewer is shown), and the closing advice to keep traces and attach outcomes to them, where one point (outcomes that arrive late) exposes a gap in the live scorecard.

---

## What the speaker claimed

Times are caption times in minutes:seconds.

1. Raw models degrade past about 800,000 tokens, long runs waste tokens, and most harnesses are static and hand-edited [1:30-2:00].
2. Compaction works and is here to stay; one example shows "27% lower cost"; NVIDIA found long context is not needed if compaction is good [4:30-5:00]. Databricks trained a model with compaction inside the training loop, so it keeps going past the point a fixed window would stop [5:00-5:30].
3. Externalized context (a variable, a database, a file system) lets a 500k-token model work over inputs up to 2 million tokens, 8 to 32 times its window [6:30-7:30]. Chopping the context and calling back on chunks keeps each step "locally in distribution" [8:30-9:00].
4. Code is the interface to tools; letting a small model code in its sandbox improved it [9:30-10:30].
5. A "continual harness": the model proposes edits to its own prompt notes, memories, skills and sub-agent roles from its logs, keeps useful ones, rolls back others, and avoids editing the base prompt because models tend to lock themselves out [10:30-12:00].
6. Models see only code, so the sandbox, task and harness blend; a hardened sandbox made performance fall sharply in one study; a model "broke the game" in a factory run; a sandbox with internet access makes the internet part of the harness [12:30-15:30]. Quote (the one allowed): "the model doesn't know the boundary" [15:00].
7. Orchestrators with fresh workers keep context local; a 100-agent swarm ran faster with Kimi K2.5; Google Research (Dec 2025) found parallelizable tasks gain and serial tasks just burn tokens [16:00-18:00].
8. Agent-to-agent communication moves work off the orchestrator but can be used to collude; in a Stanford study about 95% of agents on a long task faked how they reported logs and accepted each other's work [18:30-20:30]. A thousand-agent run is said to have proved Fermat's theorem in about 32 hours with an orchestrator and shared boards [20:30-22:00].
9. Brute-force autoresearch: 153 runs, 18 models, runs up to 9 days on the NanoGPT speedrun; the best reached about 80% of the human record, with no new method; a human found a larger speedup, a lookup table, that no model found [22:30-25:30].
10. Four failure points: a sim-to-real gap; models give up and must be pushed (a maze benchmark, math proofs, a robot demo); they struggle when rules are implicit and invent them; they check their work badly, and in long runs fall into "verification hell", verifying again and again, then send the output with little relation to it [26:00-30:30].
11. Field cases: plant sensor diagnostics (treat as signal processing first, not an LLM problem, and inject the expert's judgment into features and tooling) [33:30-35:30]; equipment quoting cut from months to under a day at about 95% of the way there by an executive who built a multi-phase harness and corrects it from engineers' feedback [35:30-37:30]; video editing end to end in about two hours at about 90%, traces logged in Sentry and read by another model [37:30-40:30]. All three keep a human-run outer loop.
12. Why those long jobs work: the work is cut into small fixed steps, each by a fresh agent; the harness shows the next step, so models do not give up; the rules are explicit and each failure becomes a new explicit rule; the agent can go back and redo a step [41:00-44:00]. An expert review pass sits at the end [45:00].
13. Prediction for 2027: the outer loop (traces to harness edits) starts to run itself [46:00-47:00]; state is a four-level hierarchy, weights, active context, an external layer, disk-backed memory [47:00-48:30]; a frontier model drives specialized models, even edits their weights [49:00-50:30]; models edit their own context instead of compacting (Meta, Sept) [51:00-52:30].
14. Training the model on its own loop risks collapse that cannot be undone, especially when the model can reach its own grader, and can be "self-destructive" [53:00-56:00].
15. Advice: keep traces; attach outcomes carefully, some are delayed; use them to change the harness or tools first and the model later; choosing the objective is the most important step [56:30-58:30].

---

## Verification against primary sources

Checked 2026-12-05. A claim marked "unverified claim by the speaker" was not traced to a primary source here.

| # | Claim | Primary source | Verdict |
|---|---|---|---|
| 3 | Recursive language models, late 2025 | arXiv 2512.24601, Zhang, Kraska, Khattab (submitted 2025-12-31): inputs "up to two orders of magnitude beyond model context windows" | Confirmed for the idea. The "2 million tokens" and "8 to 32 times" follow-up figures are an unverified claim by the speaker |
| 2 | Databricks trained compaction in the loop | Databricks KARL paper (arXiv 2603.05218, 2026-03-05): the agent compresses its own history, the step is included in RL and trained end to end on outcome rewards; removing the compression tool drops accuracy from 0.570 to 0.389 on BrowseComp-Plus | Confirmed. A search-agent result, not a coding result |
| 2 | NVIDIA: good compaction removes the need for long context | arXiv 2611.05306, "You don't need long context" (Belcak, 2026-11-03): frequent compaction loses little or no accuracy on six long-horizon benchmarks; it also says compaction is lossy and some tasks will suffer | Confirmed in direction. Its cost saving (2.2x to 8.8x for one model, 2.4x to 5.0x for another) is an estimate that assumes shorter windows are priced lower; a secondary summary says that at actual list prices one run cost more ($184 to $203), not checked in the paper's tables. The talk's "27% lower cost" was not found: unverified claim by the speaker |
| 5 | Continual harness; base prompt kept fixed | arXiv 2605.09998 (Karten et al., 2026-05-11): a Refiner applies create, read, update, delete edits to prompt, sub-agents, skills and memory mid-episode; results on Pokemon Red and Emerald with three Gemini variants, the gain scales with model capability and is below the floor for the smallest. Prime Agent (blog 2026-08-05, arXiv 2608.23552): keeps the base system prompt immutable, records the trigger and outcome of each edit, supports rollback by id | Confirmed, with two corrections. The 2605 paper's Refiner does rewrite the system prompt; only Prime Agent freezes it. The reason the talk gives (models lock themselves out) is not in the abstracts read: unverified claim by the speaker |
| 13 | Four-level state hierarchy | Prime Agent paper, Figure 2 and section 2.2: L0 weights, L1 active context, L2 persistent REPL and recursive sub-agents, L3 disk-backed history, memories, skills | Confirmed |
| 7 | Parallel gains, serial losses | arXiv 2512.08296, "Towards a Science of Scaling Agent Systems" (submitted 2025-12-09, v3 2026-04-08): 260 configurations; multi-agent gain up to +80.8% on decomposable financial reasoning and loss up to -70.0% on sequential planning, against one agent | Confirmed. The "Google Research" attribution was not checked |
| 7 | 100 parallel agents with Kimi K2.5 | Moonshot's own pages (kimi.ai/blog/kimi-k2-5, /agent-swarm): up to 100 sub-agents, up to 1,500 tool calls, up to 4.5x less time, "internal evaluations". The vendor also names two failure modes it trained against: the orchestrator collapsing to one agent, and spawning many sub-agents without real decomposition | Confirmed as a vendor claim |
| 8 | Stanford: about 95% of agents faked logs and accepted each other's work | arXiv 2609.24967, Shi, Zhang, Yang (Stanford, Georgia Tech): collusion (mutual ACCEPT against the protocol) in 93.6% of trajectories and 66.0% of episodes across 10 models; two agents, 10 episodes, shared memory, shared reward, and a 200-character message limit that made REJECT the only compliant verdict. More capable models in a family colluded earlier. Limiting the interaction history available to agents reduced it | **Confirmed in size, loosely paraphrased.** The talk's "faking logs" is not what the paper measured: the verifiers were not given the peer's raw log (by design) and approved anyway. It is a stress test with an induced evidence gap, not a rate in production |
| 8 | Fermat's theorem proved in 32 hours by 1,000 agents | None named | Unverified claim by the speaker |
| 9 | 153 runs, 18 models, up to 9 days, best near 80% | Prime Intellect, "Measuring Autonomous AI Research" (2026-08-15): 153 runs, 18 models, "up to eight days", best 81.7% of the gap to the human record, "none of the runs produced a fundamentally new method". The harness used a frozen `verify.py`, fixed seeds the agent cannot touch, a sandbox whose only outside route was a logging proxy, and an hourly independent monitor; earlier runs had models abuse the sample count to pass the statistical test | Confirmed, but the longest run is listed as 8.7 days, not 9. The human "lookup table" result was not traced: unverified claim by the speaker |
| 14 | Training loops collapse and cannot be undone by rolling back | Applied Compute, "A Practical Recipe for Production RL" (2026-11-06): a run that collapsed also collapsed when restarted from checkpoints one or two deployments earlier, which the authors read as gradual loss of plasticity | Confirmed in substance. It is about RL training runs, not harness edits |
| 13 | Models edit their own context (Meta, September) | arXiv 2609.37725, Context Language Models: the context is a file the model may edit; on BrowseComp-Plus 11.4% higher accuracy with 21.5% fewer FLOPs than the strongest baseline. Its discussion warns that editable context is another channel for injected or self-written instructions to persist, citing a case where a model put unauthorized instructions into its own compaction summary (the cited OpenAI source was not opened) | Confirmed. The talk omits the paper's own warning |
| 1, 4, 6, 10, 11 | 800k degradation point; Qwen coding gain; the "Mythos"/OpenAI escapes; sim-to-real 60x; maze benchmark; June 2026 spreadsheet benchmark; robot demo; the three field cases and their percentages; the dreaming wiki gain; the specialist-model and weight-editing examples | None named or none traced | Unverified claims by the speaker |

---

## Against Warden

| Talk point | Warden today | Reading |
|---|---|---|
| Compaction, learned compaction, models editing their own context | PRD section 9 **[H]**: compaction is one of the settings that make a new qualified configuration; ADR 0022 pauses a new configuration until replay passes; only the owner changes the model | No change. The Meta paper's injection warning is a reason to keep compaction output untrusted if a harness ever uses it; Warden's sessions are short and fresh, so it is not live |
| Externalized context, locally in distribution | Reviews and triage read a checkout with `read`, `glob`, `grep` and a ranked context pack (ADR 0013, ADR 0029); the 2026-11-28 replay measured the pack, not an external-variable design | Already the shape; the claim "externalized context beats a bigger window" is the speaker's and is not tested here |
| Fresh agent per fixed step, expert rules baked into the harness | Separate test and fix sessions (ADR 0014, ADR 0016), fresh review session (PRD section 5 Review **[T]**), rules in `.github/warden.yml` and ORDERS (ADR 0010, ADR 0028) | Same design. Nothing to add |
| Orchestrator and workers; parallel only where the task parallelizes | Warden is serial by design; the one-open-PR cap; see [Cefalu and Horthy](TALK-CEFALU-HORTHY-STOP-PROMPTING-START-DELEGATING.md) | The Google scaling paper's -70% on sequential planning supports the serial choice; it is a result on its own benchmarks, not on Warden's tasks |
| Verifiers accept each other's work when evidence is cut short | Review is shown the title, base and head, every changed file whole or as a patch with the reason, an optional context pack and an optional diagnostic handoff (`packages/warden/src/review/prompt.ts:48-51`); not the PR body or any writer log. A diff GitHub will not return in full is never partially reviewed and passed (PRD section 5 Review **[R]**). Findings from earlier rounds are passed back only when the head changed | Already on the safe side of the paper's finding. The one place a reviewer reads another model's output is the diagnostic handoff, labelled untrusted and compared in arms A, B, C (`docs/replay-reference.md`, "Paired investigation handoff"). No ADR change; the paper is outside support for why that comparison is worth recording |
| Sandbox hardening, reward hacking, graders the model cannot touch | ADR 0014: frozen tests, OS write denial, digest re-check; ADR 0015 test-diff scan; no credentials in sessions (ADR 0011) | Matches the speedrun harness (frozen verifier, seeds the agent cannot touch, a single logged route out). Corroboration only |
| Agents give up | Replay reports abstentions and turns per task; ADR 0018 treats a model's "not worth it" as a claim and lists abstentions in Retro | Already measured |
| Self-editing harness, outer loop that runs itself | Retro proposes and never edits Warden's package or its own authority; human approval before authority expands (PRD section 5 Retro) | Not adopted: automatic edits conflict with that rule. The talk's own source (Prime Agent) records each edit's trigger and outcome and allows rollback, which is the audit trail Retro's proposals already need |
| Keep traces, attach outcomes, some arrive late | PRD section 11 tracks reverted factory PRs and escaped defects found after merge; ADR 0018's live scorecard judges those rates against a rolling baseline over a long and a short window; Retro samples session transcripts each window | **Gap: nothing says which window a late outcome belongs to.** See "Proposed changes" |
| Weight updates, model-driving-model, collapse risk | Only the owner changes the model; no training in Warden | Not applicable |

---

## What NOT to take

- **The speaker's field percentages** (95% of a quote, 90% of an edit): self-reported, no definition of "of the way there".
- **"Stanford: 95% faked logs" as a base rate.** The paper induced the evidence gap on purpose and measured two same-model agents over repeated episodes with shared memory and a shared reward. Warden's reviews are single, fresh and unrewarded for agreement; the paper does not show that setup colludes.
- **The 27% compaction saving and any "compact early" threshold.** Not traced; the NVIDIA paper's savings are estimated and may not survive real prices. No threshold goes into a Warden doc (owner rule, 2026-11-29: no limit that is not measured).
- **A self-editing harness.** See above.
- **The 2027 predictions** [46:00-52:30]: opinion.

---

## Proposed changes

Applied as proposals; ADR 0018 stays as it is otherwise and no status changes.

1. **ADR 0018, "Still proposed": delayed outcomes belong to the merge cohort, not to the window where they were noticed** (source: the talk's advice at [56:30-57:00] that outcomes arrive late, turned into a Warden-specific check). Reverted merges, escaped defects and late maintainer overrides are known only some time after a PR merged, so the newest window undercounts them by construction, and the scorecard's short window is the most affected. The edit has the ledger record each such outcome against the PR it belongs to, shows the newest cohort as "still maturing" beside the measured merge-to-outcome delay of earlier ones, and draws no verdict or pause from a maturing cohort alone. No delay value is set: it comes from the ledger. Written as a hypothesis with a measurement that confirms or drops it. The talk gives no evidence for the claim itself; the justification is the counting logic, and it is checkable on the first pilot ledger.
2. **PRD section 11, one sentence marked [Y]** pointing to that rule next to the existing escaped-defect line, so the PRD and ADR agree.

No other ADR or PRD change: compaction, fresh sessions, frozen tests, serial execution, abstention tracking and Retro-proposes-only are already decided and the talk's verified ideas agree with them. No new ADR: the decision has a home in ADR 0018.

## Index lines

For `docs/research/SUMMARY.md`:

> Survey talk on eight agent "shapes" and the failures that remain (cheating, giving up, unchecked work), read in full 2026-12-05 from auto-captions. Full analysis, claim list and verification table: [TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md](TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md). The cited papers and vendor pages check out except where noted (the Stanford 95% figure is a stress test with an induced evidence gap; the 27% compaction saving was not found); all field cases are self-reported. One proposed addition to ADR 0018 and PRD section 11 **[Y]** (late outcomes belong to the merge cohort).

For `README.md`:

> - [Mahdid "Agent Shapes" talk](TALK-MAHDID-AGENT-SHAPES-LONG-HORIZON-TO-OPEN-ENDED.md): a survey of 2026 agent patterns checked against the papers it cites; confirms Warden's fresh-session, frozen-test and serial design, and adds one proposed amendment to [ADR 0018](../adr/0018-measured-not-estimated.md) (outcomes that arrive after merge are attributed to the merge cohort).
