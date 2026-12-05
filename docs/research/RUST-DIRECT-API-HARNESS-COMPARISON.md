# A direct-API harness (Rust or otherwise) compared with Warden's OpenCode path

**Domain:** What it would take for Warden to call LiteLLM, mlx-serve and Microsoft Foundry model APIs itself, instead of going through OpenCode behind the `AgentRunner` seam, written as a comparison against the current approach and run in containers on Kubernetes or Docker Compose.
**Researched:** 2026-12-05.
**Confidence:** HIGH for what each vendor's own documentation says (read directly this pass, pages dated in the tables) and for the repo's code and notes (read at `main` 9f2c29a). MEDIUM for the Rust crate facts (crates.io metadata read, source not audited). LOW for every effort estimate and for any claim about how OpenCode behaves on the wire (OpenCode was never captured on the wire; see "Evidence for the current approach's struggles"). Nothing was installed or built. The only server contact was three read-only GETs to the local mlx-serve (`/v1/models`, `/health`, `/props`).

> **Status: PROPOSED. This is a comparison only, not a change.** No code, config, ADR or `.github/warden.yml` was changed. The pool still names the model the owner chose; no model was loaded, unloaded or pulled. ADRs stay Proposed and fluid in alpha.

## Verdict

1. **The evidence does not favour a rewrite for quality reasons.** The two measured failures that motivate this question were mostly not harness failures. Replay agreement was 42%/44% with a 2-bit model and 44%/59% with a bf16 model, so the limit sat in shared inputs and scoring, not in the harness ([REPLAY-AGREEMENT-CAUSES](REPLAY-AGREEMENT-CAUSES-2026-11-28.md) lines 1-30). Nine of 64 cases were rejected for format, and 8 of 9 were recovered by changing Warden's repair round, with OpenCode unchanged ([REPLAY-QUALIFICATION](REPLAY-QUALIFICATION-2026-11-28.md) section 3). The Qwen4 closing-brace failure did not reproduce in 20 direct requests ([QWEN4-INTERACTION-PROFILE](QWEN4-INTERACTION-PROFILE.md), "Why the closing brace goes missing"), so "OpenCode causes it" is a live hypothesis with no supporting measurement yet.
2. **The evidence does show real, specific harness costs**, and they are not about model quality: the HTTP API has no response-format parameter, so structured output is prompt-only (ADR 0006 P0 record); budgets and window guarding are done by polling the message log every 400 ms (`packages/warden/src/runner/opencode.ts` 253-265); the provider check, Seatbelt rule and preflight are loopback-only, which blocks a LiteLLM or Foundry endpoint without a broker (ADR 0004, "LiteLLM gateway connection option", "Implementation gap"); and the request body, finish reason and response headers are not visible to Warden (`opencode.ts` 242 posts `{ text }` only; the QWEN4 note could not get the failed run's finish reason).
3. **For the owner's stated target (remote LiteLLM and Foundry endpoints, Kubernetes), a direct call path is more attractive than it is for model quality.** The strongest argument is control and observability of the request (per-model body, finish reason, headers, token usage, exact bytes for replay), plus no loopback-only assumption. It is not speed or accuracy.
4. **Rust is a separate question from "direct".** Direct calls can be built in TypeScript behind the existing seam (option B) at a fraction of the cost. Rust buys a single static binary, a small non-root image and memory safety, and costs a rewrite of roughly 8,300 lines of TypeScript source plus tests (`wc` over `packages/warden/src`, 2026-12-05) if done as option D. Nothing found shows Rust improving the measured failure modes.
5. **Recommended order, if the owner wants to act on any of this (not a proposal to change):** first the free test already named in ADR 0033 (capture a failing request and replay it direct); then the smallest experiment below (a thin direct runner against the OpenCode path on the same cases); only then decide among options A to D. A Linux sandbox backend is needed for Kubernetes under every option, because Seatbelt is macOS-only (`seatbelt.ts` 38, `TESTED_MACOS_MAJOR = [27]`).

## What "same functionality" and "current approach" mean

Read from the PRD (sections 3, 5, 9), the GLOSSARY and ADRs 0004, 0006, 0011, 0012, 0026, 0030, 0033.

| Responsibility | Who owns it today | Evidence |
|---|---|---|
| Task contracts (triage, implement, review, rework, retro), prompts, schemas, vetting, gates | Warden (TypeScript) | `retro/slice.ts:63`, `implement/slice.ts:50,176-177`, `replay/investigation.ts:121` |
| Serialized single writer, ledger, GitHub lease (label epoch), comment inbox | Warden | ADR 0012; `writer/lease.ts:4-27` |
| Trusted check execution (lint, typecheck, test) in an OS boundary, baseline separation, digests | Warden | `verify/executor.ts:21-33,38`; `runner/seatbelt.ts:13-28` |
| Credentials (GitHub App, no write token in sessions) | Warden credential controller | ADR 0011 |
| Provenance (tier, endpoint, model, harness per verdict) | Warden | `runner/provenance.ts:4-26` |
| Budgets (turns, tool calls, wall) as runner policy | Warden (`BudgetMonitor`) | `runner/agent-runner.ts:8-9,33-45` |
| Schema validation (Ajv strict) and one repair round | Warden | `agent-runner.ts:62-80`; `opencode.ts:281-291` |
| Session loop (model call, tool-call parsing, tool execution, message history) | **OpenCode** | `opencode.ts:238-299` |
| Tool implementations `read`, `write`, `edit`, `apply_patch`, `glob`, `grep` (no shell tool is granted) | **OpenCode** | `implement/slice.ts:50`; ADR 0030 context |
| Per-session permission engine (deny-all plus named allows, `ask` treated as deny) | **OpenCode** (Warden configures it) | `opencode.ts:238`; ADR 0006 P0 |
| Provider adapters (`@ai-sdk/openai-compatible`), request assembly, `body` merge, `limit` | **OpenCode** | `opencode.ts:141-150` |
| Context compaction and its on/off switch | **OpenCode** (Warden can turn it off) | `opencode.ts:148,258-261` |
| Interrupt and message log API | **OpenCode** | `opencode.ts:244,254` |
| Process containment of the harness itself | Warden (Seatbelt) | `opencode.ts:160-161`; ADR 0004 P0 |

The seam is already thin: `AgentRunner` has `preflight()` and `run(req, signal, monitor)` (`agent-runner.ts:20-29`); a session is a fresh serial run with a packet directory, a tool allow-list, a result schema and budgets (`agent-runner.ts:11`). The model-facing contract is one prompt plus `outputContract` (`agent-runner.ts:49-57`). That is the size of what a direct runner must satisfy.

## Evidence for the current approach's struggles, separated by cause

| Observation | Cause class | Evidence and strength |
|---|---|---|
| Triage 44% and review 42% agreement on 64 cases, Qwen3.8 2bpw | Mostly model plus Warden inputs plus scoring | [REPLAY-QUALIFICATION](REPLAY-QUALIFICATION-2026-11-28.md) lines 16-26. One run, tuning set = eval set. Strong that the numbers are low; weak on cause |
| Bf16 Inkling ties it (44%/59%) at 4x the runtime | Shared inputs (diff only, no repo context, scoring denominator) | [REPLAY-AGREEMENT-CAUSES](REPLAY-AGREEMENT-CAUSES-2026-11-28.md) "Short answer" 1-4. Inference from a tie, flagged as not proof by the later note |
| 9 of 64 never reached a label (format) | **Warden**: the repair round only fired for unparseable replies | 5 were valid JSON off schema; fixed by PR 174, 8 of 9 recovered, harness unchanged. Strong |
| Qwen4 smoke: retro and implement replies missing a closing brace | Unknown. Not reproduced direct (0 of 20 failed) | [QWEN4](QWEN4-INTERACTION-PROFILE.md) hypotheses table. OpenCode path is hypothesis 5, untested. Weak |
| Tool-session final reply bare JSON only 4 of 10 times after a tool result | **Server plus API surface**: mlx-serve skips the grammar when tools are declared; model adds prose | QWEN4 "Grammar plus tools". This would hit any client, direct or not. Medium |
| Reasoning effort never named, server applies `high` | **Warden configuration gap** (no per-model profile) | ADR 0033 context. Strong |
| Review model used a nonexistent tool and wrong glob patterns | **Warden prompt** (instructed a tool that did not exist), partly harness retrieval defaults | [AGENT-HARNESS-EVALUATION](AGENT-HARNESS-EVALUATION.md) section 2, `pr-482`. Medium |
| First fresh review attempt failed schema validation despite repair | Model | same note. Weak (one case) |
| Backlog stalled after PR 171; model-quality gate is the bottleneck | Process, owner decisions | `backlog-triage.md` headline findings 1-4 (session scratch, not committed). Medium |
| OpenCode "listening" before providers load; silent model substitution; hung on dead endpoint | **Harness** | ADR 0004 amendment 2026-11-28; ADR 0006 P0 constraints 2-3. Strong, and already mitigated in the adapter |
| Steps cap bounds model steps not tool calls; budgets enforced by polling, so calls batched in one step run before the poll sees them | **Harness** | ADR 0006 P0 record; `opencode.ts:253-265`. Strong |
| Unknown whether OpenCode forwards an unknown `body` key (`response_format`), sends `tools` for a no-tool session, or what finite output cap it adds | **Harness, unobserved** | QWEN4 "Still not verified". Weak because never captured |
| P0 isolation and runtime proofs ran on 2.2.7, not on the 2.4.x in use | **Harness version drift** | ADR 0004 amendment, "Open check". Strong |

Reading: harness-caused costs are real but concentrated in observability, structured-output plumbing, budgets and endpoint assumptions. The accuracy gap has not been attributed to the harness by any measurement in the repo. Evidence is weak in exactly the place a rewrite would need it: no experiment has compared OpenCode against direct calls on the same cases.

## The three backends: verified API facts

Status key: **Verified** = the primary page or live endpoint was read on 2026-12-05 (page date given where the page shows one). **Claimed** = a source says it; not checked. **Not found** = searched, no evidence.

### mlx-serve (live local server 26.12.1; repo `ddalcu/mlx-serve`)

| Fact | Status | Source |
|---|---|---|
| Endpoints: `POST /v1/chat/completions`, `/v1/completions`, `/v1/embeddings`, `GET /v1/models`, Anthropic `POST /v1/messages`, OpenAI `POST /v1/responses` (+ `previous_response_id` chains), `GET /health`, `GET /props`, `/tokenize`, `/metrics` (needs `--metrics`), `/v1/load-model`, `/v1/unload-model` | Verified | [docs/api.md](https://raw.githubusercontent.com/ddalcu/mlx-serve/main/docs/api.md) |
| Chat parameters: `max_tokens` (the page does not list `max_completion_tokens`), `top_k`, `repetition_penalty`, `presence_penalty`, `tools`, `response_format`, `reasoning_effort`, `enable_thinking`, `reasoning_budget_tokens`, `stream_options`, `logprobs`. Usage carries `completion_tokens_details.reasoning_tokens` and `finish_details` (`repetition_loop`) | Verified | api.md |
| Live: `GET /health` returned `{"status":"ok"}`; `/props` keys `total_slots, memory, batching, cache_transfer, server_version, plugins, registry_generation`, `server_version` 26.12.1, `total_slots` 1, `batching.supported` false with reason `no_model` at read time (point-in-time; a model was not loaded at that instant) | Verified (live GET) | `http://127.0.0.1:11234/props` |
| Live `/v1/models` row carries `loaded`, `state`, `context_length`, `max_model_len`, `batched_decode`, `capabilities` (`chat, tool_use, streaming, reasoning, json_schema`), `agent_budget` (`context`, `output`, `compaction_reserve`), `meta` (`architecture`, `quantization`, `gen_temperature/top_p/top_k`, `mtp_loaded`, `spec_exact`). The OpenAI spec itself has none of these | Verified (live GET) | `http://127.0.0.1:11234/v1/models` |
| `response_format: json_schema` is grammar-enforced on tool-less requests only; with `tools` the mask is skipped; `reasoning_effort: "none"` or `enable_thinking: false` turns thinking off, `"off"` does not | Verified 2026-12-04 by source and live requests | [QWEN4](QWEN4-INTERACTION-PROFILE.md) verified table |
| Default bind `--host 0.0.0.0`, port 11234; `--api-key` protects only non-localhost requests and defaults to none; also `--api-key-file`, `--api-key-env` | Verified | [docs/cli.md](https://raw.githubusercontent.com/ddalcu/mlx-serve/main/docs/cli.md). Consequence: on a LAN the server is open unless a key is set |
| `--max-concurrent N` default 1, concurrent requests batch-decode; `--prefix-cache-entries`, `--prefix-cache-mem` (default 2 GB), `--prefix-cache-disk`; `X-Session-Key` header tags a committed prefix entry | Verified | cli.md; api.md |
| `--lan-discover` surfaces other Macs' models as `model@peer`; remote models can appear in `/v1/models` | Verified | cli.md; [MODEL-CONNECTIONS](MODEL-CONNECTIONS.md) line 104 |
| Platform: macOS app needs macOS 26.2+ on Apple silicon; Linux downloads exist for NVIDIA GPUs only (x64 RTX 20-50, arm64 DGX Spark/GH200/Jetson Thor); Windows with NVIDIA via build script; no Docker image mentioned | Verified (README as fetched) | [github.com/ddalcu/mlx-serve](https://github.com/ddalcu/mlx-serve) |
| Licence: README says MIT; bundled third-party code keeps its own (Apache-2.0 file linked) | Verified (README as fetched) | same |
| General error body schema | Not found in api.md (400, 401, 403, 404, 408, 409, 413, 422, 503 are named per feature) | api.md |

Kubernetes and Compose consequence (verified facts plus inference): mlx-serve is a Mac-first process, so the portable pattern is a **remote endpoint over the LAN** (`--api-key` set, `--host` bound deliberately, reachable from the cluster or the Compose network), classified by MODEL-CONNECTIONS as a remote tier, not `local-enforced`. An in-cluster mlx-serve exists only for NVIDIA nodes and is a different deployment. Apple's Metal cannot be given to a Linux container, so "Warden in a container, mlx-serve on the Mac host" is the Compose pattern (`host.docker.internal` or LAN IP) and it breaks the loopback-only preflight (`opencode.ts:153,202`) under every option unless that check is generalised.

### LiteLLM proxy (docs.litellm.ai; `BerriAI/litellm`)

| Fact | Status | Source |
|---|---|---|
| Routes Anthropic-format requests to "All LiteLLM supported providers" on `/v1/messages`; tools and `tool_choice` accepted; `thinking` with `budget_tokens` minimum 1024; native passthrough for Anthropic deployments, translation elsewhere | Verified | [anthropic_unified](https://docs.litellm.ai/docs/anthropic_unified) |
| `response_format` json_schema native for OpenAI/Azure, xAI, Gemini, Vertex, Bedrock, Anthropic, Groq, Ollama, Databricks; for others "Not all models support passing the json_schema to them natively" and only optional client-side validation (`litellm.enable_json_schema_validation=True`); check with `get_supported_openai_params` / `supports_response_schema` | Verified | [json_mode](https://docs.litellm.ai/docs/completion/json_mode). Whether an OpenAI-compatible backend such as mlx-serve receives `response_format` unchanged is **not stated** on the page |
| `reasoning_content` is standardised across providers; `thinking_blocks` only for Anthropic; `reasoning_effort` maps to token budgets for older Claude (minimal/low 1024, medium 2048, high 4096, xhigh 8192, max 16384), `none` turns thinking off | Verified | [reasoning_content](https://docs.litellm.ai/docs/reasoning_content) |
| Virtual keys: `POST /key/generate` with master key (`sk-` prefix, `LITELLM_MASTER_KEY`), needs PostgreSQL (`DATABASE_URL`); per-key `models`, `max_budget`, `budget_duration`, `rpm_limit`, `tpm_limit`; values above an upper bound are rejected (400), not clamped | Verified | [virtual_keys](https://docs.litellm.ai/docs/proxy/virtual_keys) |
| Budget exceeded returns HTTP **422 by default**, `type: budget_exceeded`, configurable to 429 | Verified | [team_budgets](https://docs.litellm.ai/docs/proxy/team_budgets) |
| RPM/TPM exceeded status code and body | **Not found** (the users page fetched empty) | n/a |
| Router: `num_retries`, `fallbacks`, `context_window_fallbacks`, `content_policy_fallbacks`, `default_fallbacks`, `max_fallbacks`, `allowed_fails` + `cooldown_time`; a context-window chain that is exhausted errors rather than continuing to generic fallbacks; `disable_fallbacks: true` per request; response headers `x-litellm-model-id`, `x-litellm-attempted-retries`, `x-litellm-attempted-fallbacks` | Verified | [reliability](https://docs.litellm.ai/docs/proxy/reliability). `Retry-After` handling is not mentioned on the page |
| Health: `/health/liveliness` (no auth, 503 while shutting down), `/health/readiness` (no auth, 503 if the DB is unreachable unless `allow_requests_on_db_unavailable: true`), `/health` (key required, sends a real request to each deployment unless background checks are on) | Verified | [health](https://docs.litellm.ai/docs/proxy/health) |
| **Conflict between two LiteLLM pages:** the production page says `/health/readiness` "returns 200 even when the database is unavailable"; the health page says it returns 503 when the DB is unreachable unless the flag is set | Conflict, unresolved | [prod](https://docs.litellm.ai/docs/proxy/prod) vs health. Needs a live probe of the pinned version |
| Production: on Kubernetes one Uvicorn worker per pod (`--num_workers 1`), start load tests at 1 vCPU and 4 Gi per worker; Redis 7+ "as soon as you run more than one proxy instance"; Postgres is the supported DB; `LITELLM_SALT_KEY` must not change after adding a model; `LITELLM_MODE=PRODUCTION`; pin an immutable image digest | Verified | prod |
| Images `ghcr.io/berriai/litellm:<tag>` (a `-stable` tag exists); Helm chart in the repo at `litellm/deploy/helm/litellm`; some features sit under a separate "LiteLLM Commercial License"; docs footer says MIT | Verified (repo page and docs footer) | [github.com/BerriAI/litellm](https://github.com/BerriAI/litellm). Which features are commercial was not enumerated |
| Alias does not prove the underlying model (broker alias observed in replay) | Verified in this repo | [AGENT-HARNESS-EVALUATION](AGENT-HARNESS-EVALUATION.md) section 2 |

Gotchas that matter to a direct harness: the model id Warden sends is a LiteLLM alias, so provenance must record the response's `model` and `x-litellm-model-id`, which OpenCode does not expose to Warden; fallbacks must be off (`disable_fallbacks`) to honour "no silent cross-endpoint fallback" (ADR 0004); 422 on budget means a client treating only 429 as quota would misclassify it; the proxy adds Postgres (and Redis at more than one replica) to the deployment.

### Microsoft Foundry (Azure OpenAI v1, Foundry Models, Claude on Foundry; Microsoft Learn)

| Fact | Status | Source (page date) |
|---|---|---|
| v1 API: base `https://<resource>.openai.azure.com/openai/v1/` (also `https://<resource>.services.ai.azure.com/openai/v1/`); no `api-version` parameter; the deployment name goes in `model`; preview features use feature headers or `alpha` paths | Verified | [api-version-lifecycle](https://learn.microsoft.com/en-us/azure/ai-foundry/openai/api-version-lifecycle) (2026-05-13); [endpoints](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/endpoints) (2026-07-31) |
| Surfaces: `POST .../openai/v1/responses` (recommended for Azure OpenAI models; works with DeepSeek, Llama, Grok deployments that support it, else `400 Model not supported`), `POST .../openai/v1/chat/completions` | Verified | same pages |
| Auth: header `api-key: <key>` or `Authorization: Bearer <token>`; Entra scope shown as **`https://ai.azure.com/.default`** in every 2026 sample; role `Cognitive Services OpenAI User` | Verified | same pages. Older material used a `cognitiveservices.azure.com` scope; the pages read use `ai.azure.com`, confirm against the tenant before coding |
| Workload identity on AKS: SA annotation `azure.workload.identity/client-id`, pod label `azure.workload.identity/use: "true"` (required), token path from `AZURE_FEDERATED_TOKEN_FILE` (do not hard-code), scopes in `<resource>/.default` v2 form, max 20 federated credentials per managed identity; minimum-version table lists .NET, C++, Go, Java, Node.js, Python and **not Rust** | Verified | [workload-identity-overview](https://learn.microsoft.com/en-us/azure/aks/workload-identity-overview) (2026-10-06). The Rust `azure_identity` crate is 1.0.0 (2026-05-12) in the official `Azure/azure-sdk-for-rust` repo per crates.io, but whether it implements the workload-identity credential was **not verified** |
| Structured outputs on both APIs: Chat `response_format` `{"type":"json_schema","json_schema":{"name","strict":true,"schema"}}`; Responses `text.format` `{"type":"json_schema","name","schema","strict":true}`. Subset only: all fields `required`, `additionalProperties:false`, max 100 properties and 5 nesting levels, no `minLength/maxLength/pattern/format`, no `minimum/maximum/multipleOf`, no `minItems/maxItems/uniqueItems`, root cannot be `anyOf`; with strict function tools set `parallel_tool_calls:false` | Verified | [structured-outputs](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/structured-outputs) (2026-08-24) |
| `reasoning_effort` values vary by model (`none, minimal, low, medium, high, xhigh, max`), defaults vary (e.g. `medium` for three GPT-6 models); reasoning tokens bill as output; cap with `max_completion_tokens` (Chat) or `max_output_tokens` (Responses); `developer` role equals `system` | Verified | [reasoning](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning) (2026-12-03) |
| **Model-specific:** on Chat Completions, `gpt-6-sol/-luna`, `gpt-6.1-terra` fail with tools unless `reasoning_effort` is `none`; `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.2-sol` cannot use function tools on Chat Completions at all (they reject `none`); `gpt-5.6` models work with tools if `reasoning_effort` is omitted. Microsoft recommends the Responses API for tool calls | Verified | reasoning page lines on "function tools with reasoning_effort". Consequence: a Foundry adapter must speak Responses for those models; today's path is Chat Completions only |
| Claude on Foundry: base `https://<resource>.services.ai.azure.com/anthropic`, `POST .../anthropic/v1/messages`, header `x-api-key` or `Authorization: Bearer` (Entra scope `https://ai.azure.com/.default`), `anthropic-version: 2023-06-01` in the samples, deployment name in `model`; Global Standard for all, Data Zone Standard (US) for some; Mythos models Entra-only; a zero-data-retention subscription gets 400 `invalid_request_error` for Covered Models | Verified | [use-foundry-models-claude](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-claude) (2026-09-21, updated 2026-11-24) |
| **Conflict with a repo ruling:** MODEL-CONNECTIONS ruled `anthropic-version: 2026-10-21` with no sampling parameters; the Foundry samples send `2023-06-01` with `temperature: 1` | Conflict | MODEL-CONNECTIONS line 162 vs the Foundry page. Whether Foundry accepts `2026-10-21` is unverified |
| Quota is TPM per model; Global Standard pools quota across regions in a subscription, Data Zone Standard per data zone; RPM is a function of TPM (10 RPM per 1,000 TPM for older versions, 1 RPM per 1,000 TPM for newer `gpt-chat-latest` versions); 429 can occur below the quota metrics; max 128 tools per Chat request | Verified | [quotas-limits](https://learn.microsoft.com/en-us/azure/foundry/openai/quotas-limits) (2026-08-20) |
| `Retry-After` and `x-ratelimit-*` headers on 429 | **Not verified** (the quotas page defers to a separate quota how-to page that was not read) | n/a |
| Content filter: error shape (HTTP 400 `content_filter`, `finish_reason: content_filter`) | **Not verified** (the content-filter page URL returned 404; knowledge of the behaviour is from memory, not this pass) | n/a |
| Pricing and metering per model | **Not verified** (not read) | n/a |

## Minimal call patterns (concrete)

All three accept an OpenAI-shaped request. What differs is the knobs. Bodies below are request shapes taken from the pages above and from the live QWEN4 verification; replies are described, not invented.

**mlx-serve, tool-less structured request (Chat Completions)**
```
POST http://<host>:11234/v1/chat/completions
Authorization: Bearer <key>            # required off-loopback only if --api-key is set
{ "model": "<id from /v1/models>",
  "messages": [{"role":"system","content":"..."},{"role":"user","content":"<packet>"}],
  "reasoning_effort": "none",          # or omit (server default for Qwen4 is high); "off" is NOT accepted here
  "response_format": {"type":"json_schema","json_schema":{"name":"retro","strict":true,"schema":{...}}},
  "max_tokens": 24000, "stream": false }
```
Reply: `choices[0].message.content` is the bare JSON (grammar-enforced only because no `tools` are declared), `reasoning_content` carries thinking, `usage.completion_tokens_details.reasoning_tokens` counts it, `finish_reason` should be `stop`; `length` means the cap was hit.

**mlx-serve, tool session** adds `"tools":[{"type":"function","function":{"name":"read","parameters":{...}}}]`, `"parallel_tool_calls": false` (honoured per MODEL-CONNECTIONS line 101). The grammar is skipped; the final reply needs a separate tool-less request carrying the schema, or Ajv plus one repair round (ADR 0033 question 5).

**LiteLLM proxy (same body, different base and key)**
```
POST https://<litellm>/v1/chat/completions      Authorization: Bearer sk-<virtual key>
{ "model": "<alias>", "messages": [...], "response_format": {...}, "reasoning_effort": "low",
  "metadata": {"disable_fallbacks": true} }      # exact placement of this flag per request: confirm on the pinned version
```
Read `x-litellm-model-id` and the body's `model`; record both. Treat 422 `budget_exceeded` and 429 as distinct quota outcomes (ADR 0004 "no silent fallback"; PRD section 9 "authentication, quota and protocol errors are reported distinctly").

**Foundry, Responses with a function tool and structured final text**
```
POST https://<resource>.openai.azure.com/openai/v1/responses
api-key: <key>   |   Authorization: Bearer <Entra token, scope https://ai.azure.com/.default>
{ "model": "<deployment name>", "input": [ {"role":"developer","content":"..."}, {"role":"user","content":"<packet>"} ],
  "tools": [ {"type":"function","name":"read","parameters":{...},"strict":true} ],
  "parallel_tool_calls": false, "reasoning": {"effort":"medium"},
  "text": {"format": {"type":"json_schema","name":"review","schema":{...},"strict":true}},
  "max_output_tokens": 16000 }
```
Tool results go back as `function_call_output` input items (shape from the OpenAI Responses reference; the Foundry page read here shows only the structured-output request, so the item shape is **claimed**). Schemas must be rewritten to the strict subset (all required, no `minItems/maxItems`).

**Foundry, Claude Messages**
```
POST https://<resource>.services.ai.azure.com/anthropic/v1/messages
x-api-key: <key>  |  Authorization: Bearer <token>      anthropic-version: 2023-06-01
{ "model": "<deployment name>", "max_tokens": 8192, "messages": [...], "tools": [...],
  "thinking": {"type":"adaptive"}, "output_config": {"effort":"high"} }
```
Both the first-party parameters and the version header need reconciling with the repo's `2026-10-21` ruling.

## What a direct harness must implement (feature inventory)

Size is relative to one engineer-week: S under 1 week, M 1 to 3 weeks, L over 3 weeks. **All sizes are estimates, not measurements** (ADR 0018 requires saying so); the work breakdown at the end uses the same scale.

| Feature | What OpenCode gives today | Direct implementation | Size | Reuse from the TypeScript code (file:line) |
|---|---|---|---|---|
| Tool-call loop (model call, parse `tool_calls`, run, append, repeat; parallel calls; max turns) | Session loop and batching | A loop over Chat Completions or Responses items; one code path per API style | M | Budget accounting `agent-runner.ts:33-45`; turn shape `opencode.ts:75-90` |
| Tool schemas and execution: `read`, `glob`, `grep`; `write`, `edit`, `apply_patch` | Built-in implementations, per-call defaults (glob/grep 100 matches, read 2,000 lines/entries, verified for 2.4.3 only) | Re-implement with `ignore`, `globset`, `grep-searcher` (Rust) or `fast-glob`/ripgrep (TS); `edit` and `apply_patch` semantics must match what prompts expect | M (read-only three) plus M (write three) | Tool names `implement/slice.ts:50`; navigation guidance `agent-runner.ts:53-55` |
| Path confinement (read-only repo under `./repo`, packet read-only, writable workspace with `denyWrite`) | OpenCode permissions plus Seatbelt | Canonicalise, reject `..` and symlink escapes in the tool layer; keep an OS boundary as the real control | M | `seatbelt.ts:13-28,95`; `ContainmentSpec` |
| Permission engine (deny-all plus allow list; `ask` = deny) | Per-session `permissions` rules | A static allow-list per request; trivial because no shell is ever granted | S | `opencode.ts:238`; ADR 0006 P0 |
| Budgets: turns, tool calls, wall time, tokens; interrupt | Polled from message log every 400 ms; `steps` cap only bounds model steps | Exact, in-loop, checked before each tool run; wall time via cancellation | S | `agent-runner.ts:8-9,33-45,62-75` |
| Stop and interrupt (writer stop control, fresh session recovery) | `POST /api/session/:id/interrupt` | Drop the in-flight HTTP request (abort); fresh session is the recovery rule | S | `opencode.ts:244`; ADR 0006 P0 constraint 4 |
| Structured output per model and task (ADR 0033) | Prompt-only; no format parameter on the HTTP API | Choose per profile: `response_format` json_schema on tool-less requests, tool-less final request after tools, or prompt-only; always Ajv | M (three backends, three schema subsets) | `outputContract` `agent-runner.ts:49-57`; Ajv `runValidated` `:62-75`; `extractJson` `opencode.ts:67-71` |
| Repair round with the validator's own message | Same session, second prompt | Append two messages; trivial | S | `repairPrompt` `agent-runner.ts:78-80`; `opencode.ts:281-291` |
| Context and compaction policy | OpenCode auto-compaction (switchable), Warden window guard | Decide: no compaction (fail with `length`/overflow outcome) or a simple summarise-and-restart; Warden already prefers fresh sessions | M if compaction wanted; S if refused | `opencode.ts:148,258-261`; `windowProblem` `:132-139` |
| Transcript and trace capture (exact requests, replies, finish reasons, tokens, headers) | Message log through the API; no request bytes | Write every request and response verbatim; this is the main gain | S | `OpenCodeTrace` `opencode.ts:33`; replay manifest `docs/replay-reference.md` 40-55 |
| Streaming vs non-streaming | Provider adapter streams internally | Non-streaming is simpler and sufficient for batch scans; streaming needed only for liveness and early abort | S (non-stream) / M (stream) | n/a |
| Retries and idempotency | Provider adapter; unknown policy | Retry only on 429/5xx/connect errors with `Retry-After`, never retry a tool-executing turn blindly, never switch endpoint | M | PRD section 9 (outage is not an item failure) |
| Determinism for replay | Server-side only | Record seed (where supported), sampling, effort, body digest; replay from stored bytes | S | `samplingBody` `opencode.ts:60-65`; replay manifest |
| Provenance (tier, endpoint, exact model, harness version) | Resolved-routing check via `/api/provider` | Read the response `model` and `x-litellm-model-id`; harness label becomes Warden's own version | S | `provenance.ts:4-26`; `judgeRouting` `opencode.ts:100-115` (replaced) |
| Endpoint registry, auth (key, Entra bearer, LiteLLM virtual key), classification beyond loopback | Loopback only; no credential support | New: per-endpoint auth strategy and tier, no key in prompts or tools | M | `classifyBaseURL` `opencode.ts:36-42`; MODEL-CONNECTIONS lines 136-151 |
| Foundry Entra token (workload identity) | n/a | Token acquisition and refresh in Rust (crate maturity unverified) or via a sidecar | M | n/a |
| Boundary for the harness process | Seatbelt around OpenCode | The harness holds credentials and the network, so it must not execute candidate code; candidate execution stays in the trusted executor under its own boundary | M (Linux backend: new) | `executor.ts:21-33`; ADR 0004 constraint 1 (two boundaries) |
| MCP client (ADR 0030, none adopted) | OpenCode MCP is disabled | `rmcp` client if ever needed | M, deferred | ADR 0030 |

What the TypeScript code already holds and a port would reuse unchanged: the seam types, `runValidated`, `BudgetMonitor`, `outputContract`, `repairPrompt`, Ajv schemas, executor, Seatbelt, provenance, writer. Because the seam is TypeScript, a Rust runner is reusable only as a separate process (options C, D).

## Rust ecosystem evidence (crates.io API read 2026-12-05; source not audited)

| Need | Crate | Version and date | Licence | Notes |
|---|---|---|---|---|
| HTTP | `reqwest` | 0.13.5, 2026-09-08 | MIT OR Apache-2.0 | about 997 M downloads; TLS backend choice by feature |
| OpenAI-style client | `async-openai` | 0.43.0, 2026-11-01 | MIT | **Unofficial** per its README; Chat Completions and Responses behind cargo features; `byot` feature lets custom request/response types carry non-standard fields (needed for `top_k`, `reasoning_content`); retry with backoff on rate limits; Azure support listed generally, `AzureConfig` not confirmed |
| Multi-provider client | `genai` | 0.7.7, 2026-12-03 (0.8.0-alpha.1 same day) | MIT OR Apache-2.0 | about 714 k downloads; fast-moving pre-1.0 |
| Agent framework | `rig-core` | 0.47.2, 2026-12-02 | MIT | pre-1.0, "opinionated"; it would own the loop, which is the thing being decided |
| MCP | `rmcp` | 3.12.1, 2026-12-02 | Apache-2.0 | README: "official Rust Model Context Protocol SDK"; stdio child-process and streamable-HTTP clients; MCP 2026-07-28 spec |
| GitHub | `octocrab` | 0.55.0, 2026-12-02 | MIT OR Apache-2.0 | GitHub App JWT auth not re-checked this pass |
| Azure identity | `azure_identity` | 1.0.0 (2026-05-12); 1.1.0-beta.2 | MIT | in `Azure/azure-sdk-for-rust`; workload identity credential not verified |
| JSON Schema validation | `jsonschema` | 0.64.1, 2026-12-02 | MIT | 2020-12 support not re-checked; Warden's schemas declare 2020-12 (`implement/slice.ts:51`) |
| Search | `grep-searcher` (ripgrep) | 0.1.18, 2026-11-22 | Unlicense OR MIT | with `ignore` and `globset` from the same family (not re-fetched) |
| Linux sandbox | `landlock` | 0.4.8, 2026-11-20 | MIT OR Apache-2.0 | kernel feature since 5.13, needs `CONFIG_SECURITY_LANDLOCK` and `no_new_privs`; TCP connect/bind rules need a newer ABI (4), kernel version for it not confirmed on the kernel page ([docs.kernel.org](https://docs.kernel.org/userspace-api/landlock.html)) |
| Official vendor SDKs | OpenAI, Anthropic | **Not found** | n/a | web search found only community crates; absence of evidence, not proof. An `anthropic_rust` crate points at `github.com/anthropics/anthropic-sdk-rust` but nothing shows Anthropic maintains it |
| Not re-checked this pass | `tokio`, `serde`, `schemars`, `tracing`, `opentelemetry`, `tree-sitter` | | | Standard choices from general knowledge; maturity not evidenced here |

Reading: HTTP, validation, search, MCP and sandbox pieces are mature. The LLM-client layer is community-maintained and fast-moving, and none of it knows mlx-serve's extensions. A Warden-owned thin client on `reqwest` (or `fetch` in TypeScript) is smaller than adopting a framework and keeps the exact request bytes. An adjacent option not evaluated: OpenAI's Codex CLI is Apache-2.0 and documents a headless `codex exec` with `--output-schema` ([noninteractive docs](https://developers.openai.com/codex/noninteractive)); whether it can target mlx-serve, LiteLLM or Foundry, and what its sandbox is, were **not verified**.

## Deployment on Kubernetes and Docker Compose

| Concern | What the repo requires | Direct-harness implication | Status |
|---|---|---|---|
| Images | Not defined today; Warden is a Node CLI (`packages/warden`, version 0.1.0-p4) | Rust gives one static binary and a small image; TypeScript needs a Node image; either way OpenCode is no longer in the image if bypassed | Inference |
| Non-root, read-only root FS | Implied by ADR 0004 (isolation) | Set `securityContext` `runAsNonRoot`, `readOnlyRootFilesystem`, drop capabilities; writable `emptyDir` for workspaces | Standard Kubernetes practice, not re-fetched |
| Secrets | ADR 0011: no write credentials in sessions; App private key never shipped | GitHub App key in a Secret mounted only into the writer/credential container; the model-calling container holds only a model key or an Entra token; separate containers | Design |
| Foundry identity | n/a | AKS workload identity (annotation, label, `AZURE_FEDERATED_TOKEN_FILE`) avoids a static key; Rust support to be confirmed | Verified for the mechanism, unverified for Rust |
| Sweeps | ADR 0026: external `workflow_dispatch`, because GitHub's schedule is best effort | A Kubernetes `CronJob` creating a `Job` is an outside scheduler and can call `workflow_dispatch` (as launchd was proven to do, REPLAY-QUALIFICATION section 5); or the Job runs the sweep directly | Inference |
| Single writer under replicas | ADR 0012: label-epoch lease on GitHub, fenced writes, inbox | Already replica-safe by design (the lease lives in GitHub, not on the host); a Kubernetes `Lease` (`coordination.k8s.io/v1`, `holderIdentity`, `leaseDurationSeconds`, `renewTime`) is an optional extra hint, not a replacement | Mechanism verified ([leases](https://kubernetes.io/docs/concepts/architecture/leases/)) |
| One scan at a time | PRD section 9: local lock | Replace the host lock with `concurrencyPolicy: Forbid` on the CronJob plus the lease | Inference |
| Candidate-code execution isolation | ADR 0004: an actual OS or container boundary, no home credentials, no unrestricted network | Seatbelt does not exist on Linux. Options: a `RuntimeClass` with gVisor or Kata ([runtime-class](https://kubernetes.io/docs/concepts/containers/runtime-class/); handler names are cluster-specific), a per-run Job with a deny-all `NetworkPolicy`, or Landlock inside the pod. None is proven for Warden. ADR 0004 recorded Docker as "not evaluated" | Unverified, required under every option |
| Compose (small deployments) | ADR 0004 local-first | One Compose file with `warden` (non-root, read-only), optional `litellm` + `postgres`, `host.docker.internal` for a Mac mlx-serve; Seatbelt cannot run in a Linux container, so macOS-native mode (today) and Linux-container mode are two modes with different guarantees (say so in provenance tier) | Design |
| Observability | `warden status`, run reports | Structured JSON logs and traces; OpenTelemetry crates not evidenced here | Unverified |
| Upgrade and data migration | State is the GitHub ledger comment plus a local journal (ADR 0012), not a database | A direct harness does not touch the ledger format; the transcript path and run-report shape would need a compatibility check | Inference |

## Options A to D

| Criterion | A: keep OpenCode | B: direct calls in TypeScript, second adapter | C: Rust runner as a sidecar service | D: full Rust Warden |
|---|---|---|---|---|
| What changes | Nothing; apply ADR 0033, capture requests | New `AgentRunner` adapter (ADR 0006 allows it) next to `OpenCodeRunner`; same prompts, schemas, executor, writer | Rust process exposing the same `preflight`/`run` over HTTP or stdio; TypeScript keeps everything else | Everything rewritten in Rust |
| Structured-output reliability | Prompt-only, repair round; grammar only if `body.response_format` is forwarded (unknown) | Full control per model and task (ADR 0033 profile); the same grammar caveat with tools applies | Same as B | Same as B |
| Control of request body and params per model | Via `body` merge only; opaque beyond that | Full | Full | Full |
| Observability and replay determinism | Message log; no request bytes or headers | Exact request/response capture, finish reason, headers | Same, across a process boundary | Same |
| Security boundary | Proven on 2.2.7 only; loopback only | Smaller: no third-party agent runtime in the trust path; still needs a Linux boundary | Credentials move into a new process; an extra boundary to design | Strongest memory-safety story; largest new attack surface in rewrite churn |
| Portability (Kubernetes, Compose) | OpenCode binary plus Node; Linux behaviour of OpenCode and its Seatbelt-less operation not evaluated | Node image only; cleaner than A | Two images; clean contract | One small image |
| Speed and overhead | A server start per session and 400 ms polling (`opencode.ts:161,264`); measured only as end-to-end wall time | Removes the server start and polling; model time dominates either way (replay 32 min vs about 2 h came from the model, not the harness) | Adds an RPC hop | Same as B/C |
| Ecosystem leverage | OpenCode tools, MCP, LSP, compaction, upstream fixes | Loses those; keeps all TypeScript libraries; ADR 0030 MCP deferred anyway | Gains Rust libraries; loses TS reuse at the seam | Loses the TypeScript investment |
| Maintenance burden | Version drift on a 2.x range, proofs not re-run (ADR 0004 "Open check") | Own six tools and a loop; small, but yours | Two languages, two toolchains | One language, a long migration |
| Time to parity (estimate) | 0 | Weeks for read-only tasks; more for implement/rework | Weeks to months | Months |
| Risk | Continued opacity; hypothesis stays untested | Parity bugs in tools; reimplementing what OpenCode already hardened | Seam churn | Highest: rewrites 8,300 lines of source plus tests to answer a question B can answer |
| Licence and pinning | OpenCode 2.x range, Homebrew path hard-coded (`opencode.ts:19`) | None added | `reqwest`, `rmcp` etc. permissive | Same |
| Evidence it fixes the observed struggles | n/a (it is the baseline) | None yet; testable cheaply | None yet | None; adds cost with no measured benefit |

No advocacy: on the evidence, A with ADR 0033 is the default; B is the cheapest way to test whether the harness matters; C and D are justified, if at all, by deployment preferences (a single static binary, no Node), not by any demonstrated reliability gain.

## Risks of going direct

- **Reimplementing hardened behaviour.** OpenCode's tools carry defaults and edge handling (pagination, truncation) the prompts now depend on (`agent-runner.ts:53-55`). Parity bugs would show up as quality changes that replay might misattribute to the model.
- **A qualification covers one configuration** (ADR 0022, PRD section 9 [H]): swapping the harness invalidates existing qualifications and replay baselines. Comparisons must stay within a configuration, as the Hugging Face harness-adapter note also says.
- **Three schema dialects.** mlx-serve's grammar subset omits array bounds; Azure strict mode requires all fields required and drops `minItems/maxItems`, min/max and patterns. Warden's schemas use bounds (QWEN4 note, retro schema). Each backend needs a schema rewriter plus the unchanged Ajv check, and a rewritten schema is a different contract.
- **Credentials in the harness.** A direct runner holds a model key or Entra token and makes network calls itself, so it must never share a process or boundary with candidate code (ADR 0004 constraint 1, ADR 0011).
- **Foundry API drift.** Model-specific tool rules (GPT-6 on Chat Completions) and the `ai.azure.com` versus older scope show the surface changes quickly; pages read are dated 2026-05 to 2026-12.
- **Rust-specific:** pre-1.0 LLM client crates, workload identity support unverified, a second language for a one-owner project (ADR 0009's boundary considerations apply).

## The smallest experiment (ADR 0018 style, replay-measured)

**Question:** On the same cases, model and settings, does a direct-call runner beat the OpenCode path on first-attempt valid structured output, repair rate, turns, tokens and wall time, without changing recall or precision?

**Step 0 (free, already specified in ADR 0033):** run a Warden retro through the OpenCode path with `WARDEN_RUNNER_DEBUG=full`, capture the exact request and reply and finish reason, and replay that request N times straight at the server. If the failure does not recur direct and does recur through OpenCode, the harness is implicated and the experiment is worth running. If it recurs direct, it is model or server, and no harness change helps.

**Arms (one variable: the runner):**
- **A:** current `OpenCodeRunner`.
- **B:** a thin direct runner written in **TypeScript** behind the same `AgentRunner` interface: Chat Completions only, non-streaming, the three read tools plus the three write tools, in-loop budgets, the same prompt files and `outputContract`, the same single repair round, request and response bytes stored.
- **B-Rust (optional):** the same logic in a Rust binary, used only if the owner wants to test Rust-specific overhead; it cannot change what the model returns, so it is not needed to answer the quality question.

**Cases and N:** retro (tool-less), triage, review (read-only tools), implement test-session (write tools) from the existing replay set, with the dev/holdout split respected (`--split`). The owner asked for N at least 10. Honest power note: 0 failures in 10 leaves a 95% upper bound near 26% per reply (QWEN4 note), so N=10 per case detects only large gaps. Suggested: 30 per arm on tool-less cases (cheap, about 1 to 4 k tokens of reasoning each in the QWEN4 smoke) and at least 10 per case on tool cases, reported with paired counts and an interval, not a bare rate.

**Measures per case:** first-attempt valid-JSON rate; Ajv-valid rate; repair rate; rejected-after-repair; turns; tool calls; input and output and reasoning tokens; wall time; finish reason; `length` finishes; plus defect recall and finding precision (so a well-formed reply is never counted as a better judgment, ADR 0033 and ADR 0018). Cost compared only on cases both arms passed (decided 2026-11-28).

**What would falsify a rewrite:** (1) B's first-attempt valid rate and repair rate are not better than A's outside the paired interval; or (2) B is better on format but recall and precision do not rise (format was never the binding constraint, as the replay causes note suggests); or (3) the step-0 failure recurs direct. Any of these means the harness is not the cause and options C and D lose their quality justification, leaving only deployment arguments. A result where B wins on format and observability and ties on judgment supports B as a second adapter, not a rewrite.

**Pre-registration:** set the thresholds before running (ADR 0018, "measured, not estimated"); state the tuning-set versus holdout use.

**Rough work breakdown (estimates, not measured):**

| Item | Size |
|---|---|
| Step 0 capture and direct replay of one failing request | S (under 1 day, mostly existing flags) |
| Direct runner skeleton: preflight, request builder per endpoint style, non-streaming loop, abort, in-loop budgets | M |
| Three read-only tools with confinement, tested against the same repo snapshots OpenCode sees | M |
| Write tools and `denyWrite` enforcement for the implement arm | M |
| Request/response archive and replay manifest fields | S |
| Run and analysis (paired counts, intervals) | M (model time dominates; replay of 64 cases took 32 min on one model and about 2 h on another) |
| Linux sandbox backend (needed for any Kubernetes run of candidate code) | L, and independent of this experiment |

## Open owner decisions (real choices only)

1. **What is the goal: fix model reliability, or run on Kubernetes?** The evidence supports the experiment for the first and a Linux sandbox plus endpoint registry for the second. They are separate work and either can happen without the other.
2. **Experiment language:** TypeScript behind the seam (fastest, measures the harness question) or Rust prototype (tests Rust deployment benefits, answers a different question).
3. **Which Foundry models are actually deployed, and on which API surface** (Responses vs Chat Completions, Claude Messages)? The GPT-6 tool rule makes this a prerequisite for any Foundry adapter; the deployed model list was not provided and not verified.
4. **LiteLLM in front of Foundry and mlx-serve, or direct to each?** In front gives one credential, budget and routing point (and 422/429 semantics to handle); direct gives exact provenance and no extra Postgres. Mixed is possible.
5. **Anthropic API version:** keep the `2026-10-21` ruling for Messages endpoints, or accept Foundry's documented `2023-06-01` and its sampling parameters, per backend?
6. **Linux sandbox backend for candidate-code execution in a cluster:** gVisor or Kata RuntimeClass, per-run Job with deny-all NetworkPolicy, Landlock in-pod, or no candidate execution in cluster (review and triage only). This is infrastructure the owner controls.
7. **Is Docker Compose a supported mode with weaker guarantees than macOS Seatbelt mode** (labelled in provenance), or must both modes meet one bar?

## Not verified (explicit list)

- Any behaviour of OpenCode on the wire (tools sent for a no-tool session, forwarded unknown `body` keys, finite output cap, request ordering), and OpenCode on Linux or in a container.
- Whether `response_format` passes unchanged through LiteLLM to an OpenAI-compatible backend such as mlx-serve; LiteLLM's RPM/TPM 429 body; `Retry-After` handling in LiteLLM; where `disable_fallbacks` is placed per request; which LiteLLM features are commercial-licensed; the readiness behaviour conflict between two LiteLLM pages.
- Foundry: `Retry-After`/`x-ratelimit` headers, content-filter error shapes (page returned 404), pricing and metering, regions per model, data residency terms beyond deployment-type names, whether `anthropic-version: 2026-10-21` is accepted, the Responses `function_call_output` item shape from a Foundry page, the exact deployed models.
- Rust: workload identity in `azure_identity`, `octocrab` GitHub App JWT flow, `jsonschema` draft 2020-12 coverage, OpenTelemetry crates, tree-sitter, Landlock ABI/kernel mapping for network rules, any official OpenAI or Anthropic Rust SDK (not found, not proven absent), Codex CLI as a reusable harness.
- mlx-serve: error body schema, behaviour under concurrent batching for Warden's load, the `/props` batching state when a model is loaded (it read `no_model` at the moment of the GET), a Docker or Kubernetes deployment story, exact licence file contents.
- All effort sizes and the 8,300-line figure's meaning for a rewrite (the line count is a file count of `packages/warden/src`, not a measure of port effort).
- The backlog triage note cited above lives in the session scratchpad, not the repo; its claims are repo-derived but the file is not committed.

## Sources

Repo: `packages/warden/src/runner/{opencode,agent-runner,seatbelt,provenance}.ts`, `verify/executor.ts`, `writer/lease.ts`, `implement/slice.ts`, `retro/slice.ts`, `replay/investigation.ts`; [PRD](../prd/0001-warden-of-the-gate.md) section 9; ADRs [0004](../adr/0004-local-first-open-harness-runtime.md), [0006](../adr/0006-agentrunner-adapter-seam.md), [0011](../adr/0011-credential-controller.md), [0012](../adr/0012-serialized-actions-state-writer.md), [0026](../adr/0026-external-dispatch-for-sweep.md), [0030](../adr/0030-tool-surface-is-configuration-mcp-joins-by-replay.md), [0033](../adr/0033-per-model-interaction-profile.md); notes [QWEN4-INTERACTION-PROFILE](QWEN4-INTERACTION-PROFILE.md), [MODEL-CONNECTIONS](MODEL-CONNECTIONS.md), [LITELLM-INFERENCE-PROVIDER](LITELLM-INFERENCE-PROVIDER.md), [AGENT-HARNESS-EVALUATION](AGENT-HARNESS-EVALUATION.md), [REPLAY-QUALIFICATION](REPLAY-QUALIFICATION-2026-11-28.md), [REPLAY-AGREEMENT-CAUSES](REPLAY-AGREEMENT-CAUSES-2026-11-28.md), [HARNESS-ADAPTERS-AT-SCALE](HARNESS-ADAPTERS-AT-SCALE.md), [TALK-KUMAR](TALK-KUMAR-CODING-AGENT-HARNESS-FROM-AN-EMPTY-LOOP.md).

External (fetched 2026-12-05): mlx-serve [api.md](https://raw.githubusercontent.com/ddalcu/mlx-serve/main/docs/api.md), [cli.md](https://raw.githubusercontent.com/ddalcu/mlx-serve/main/docs/cli.md), [repo](https://github.com/ddalcu/mlx-serve); LiteLLM [json_mode](https://docs.litellm.ai/docs/completion/json_mode), [virtual_keys](https://docs.litellm.ai/docs/proxy/virtual_keys), [reliability](https://docs.litellm.ai/docs/proxy/reliability), [prod](https://docs.litellm.ai/docs/proxy/prod), [health](https://docs.litellm.ai/docs/proxy/health), [team_budgets](https://docs.litellm.ai/docs/proxy/team_budgets), [reasoning_content](https://docs.litellm.ai/docs/reasoning_content), [anthropic_unified](https://docs.litellm.ai/docs/anthropic_unified), [repo](https://github.com/BerriAI/litellm); Foundry [api-version-lifecycle](https://learn.microsoft.com/en-us/azure/ai-foundry/openai/api-version-lifecycle), [endpoints](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/endpoints), [structured-outputs](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/structured-outputs), [reasoning](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/reasoning), [quotas-limits](https://learn.microsoft.com/en-us/azure/foundry/openai/quotas-limits), [Claude on Foundry](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-claude), [AKS workload identity](https://learn.microsoft.com/en-us/azure/aks/workload-identity-overview); Kubernetes [leases](https://kubernetes.io/docs/concepts/architecture/leases/), [RuntimeClass](https://kubernetes.io/docs/concepts/containers/runtime-class/); [Landlock](https://docs.kernel.org/userspace-api/landlock.html); [rmcp README](https://raw.githubusercontent.com/modelcontextprotocol/rust-sdk/main/README.md); [async-openai README](https://raw.githubusercontent.com/64bit/async-openai/main/async-openai/README.md); crates.io API pages for `reqwest`, `async-openai`, `genai`, `rig-core`, `rmcp`, `octocrab`, `azure_identity`, `jsonschema`, `landlock`, `grep-searcher`; [Codex non-interactive](https://developers.openai.com/codex/noninteractive).
