# LiteLLM OpenAI-compatible inference gateway alongside mlx-serve

> **Note added 2026-12-29.** Runtime status below is that of 2026-11-30. Since 2026-12-09 a registered endpoint that is remote or needs a key runs through the loopback forwarder (W-67, [MODEL-CONNECTIONS](MODEL-CONNECTIONS.md)). A live remote run, cap enforcement and the classification check are still open.

**Researched:** 2026-11-30.
**Status:** Connection research and historical synthetic API smoke check. Warden now has an experimental replay-only broker selector; full gateway integration and qualification remain unimplemented. Credential values, deployment-specific identifiers and deployment-specific replay results are omitted.

## Recommendation

**Offer `litellm-gateway` as an explicitly selected OpenAI Chat Completions endpoint alongside `mlx-serve`, through the existing OpenCode harness.** Keep MLX for development/testing. Do not replace the harness with Copilot Chat, add another LiteLLM deployment, or silently fail over between providers. Provider IDs, hostnames and credential names below are generic examples, not deployment-specific requirements.

There are two distinct setup paths:

1. **Standalone OpenCode:** a custom OpenAI-compatible provider can connect directly to a LiteLLM gateway using its API root, an API-key reference and the exact gateway model ID. The configuration template below is for that connection test.
2. **Warden:** full integration still requires an approved endpoint entry and trusted connection layer. An experimental replay-only `broker` selection can use a separately operated loopback broker, but cannot qualify a model or activate live work. The operator is responsible for that broker, upstream authentication and confirmed limits; the configured upstream is an assertion, not an independently verified attestation. Changing `--model-url` alone is not a gateway configuration.

This follows the endpoint design already approved in [MODEL-CONNECTIONS](MODEL-CONNECTIONS.md), rather than introducing a new runtime architecture.

## Sources and evidence boundaries

External research checked public primary documentation:

- The supplied gateway's public API UI and OpenAPI document, inspected during research; deployment-specific addresses are intentionally omitted. See [LiteLLM documentation](https://docs.litellm.ai/docs/) for the technology, not proof of any deployment's enabled features.
- [OpenCode provider configuration](https://opencode.ai/docs/providers/) and [model configuration](https://opencode.ai/docs/models/).
- [Older OpenCode v1.2.27 provider documentation](https://raw.githubusercontent.com/anomalyco/opencode/v1.2.27/packages/web/src/content/docs/providers.mdx), to distinguish older configuration syntax from current documentation.
- [VS Code model-provider configuration](https://code.visualstudio.com/docs/agent-customization/model-providers), [BYOK/model access concepts](https://code.visualstudio.com/docs/agents/concepts/language-models) and the user's [language-model documentation link](https://code.visualstudio.com/docs/agent-customization/language-models).

The supplied setup instructions are user-provided first-party material, not an independently tested connection. No private catalog or authenticated model list was accessed. The LiteLLM VS Code extension's exact publisher/source and credential handling were not independently established.

The supplied service's public API description identifies the **LiteLLM API**. That identifies the interface technology, not every deployment's binary version, enabled model access or upstream architecture. The initial external research made no authenticated requests; the follow-up below records the limited live checks separately.

## Initial connection check (2026-11-30)

The operator requested testing the automatic-routing model, reported here only as `gateway-auto`. The existing local credential was used in memory; no key value was printed or written to configuration.

| Check | Observed result |
|---|---|
| Authenticated model discovery | HTTP 200; 21 advertised models, including all five entries supplied by the operator. The original requested ID had a spelling mismatch; the corrected automatic-routing entry was unambiguous. |
| Synthetic non-streaming Chat Completions | HTTP 200; exact expected `CONNECTION_OK` reply; finish reason `stop`; approximately 957 ms for the request. |
| Reported usage | 33 prompt tokens, 180 completion tokens, 213 total tokens. The request supplied `max_completion_tokens: 64`; reported completion usage exceeded it. Output-cap enforcement is therefore **not proven** and needs investigation before relying on a spending limit. |
| Installed harness | OpenCode 2.4.3. |
| Synthetic OpenCode session | **Blocked before prompting:** the default model returned by the harness API did not match the explicitly selected provider/model/endpoint. No substitution was accepted. An explicit config path and a configuration using the existing user's schema did not resolve this check. |
| Comparable Warden replay | **Not started at the time of this check.** API connectivity is not equivalent to a successful replay or model qualification. |

During this initial check, only a fixed synthetic connectivity prompt was sent to inference; no source, issue text, replay fixtures or private repository data was sent. Temporary harness processes/configuration from that check were stopped and removed. These observations do not establish streaming, tools, model limits, model identity stability behind automatic routing or replay quality.

## What the gateway interface establishes

| Item | Evidence | What remains to prove |
|---|---|---|
| Chat Completions | User setup and the inspected public API document name `/v1/chat/completions`. | The selected key/model can complete a request at the operator-configured host. |
| Model discovery | API document lists authenticated `GET /v1/models`. | Exact IDs available to this key. Do not guess Nemotron/Gemma names or copy a display label. |
| Authentication | User setup specifies `Authorization: Bearer`. The API document includes HTTP bearer and an `x-litellm-api-key` scheme. | The granted key's behavior; start with the supplied bearer contract, not header guessing or simultaneous credentials. |
| Other protocols | The API document also lists Responses and Messages paths. | Whether enabled, permitted for this key/model and conformant. Route presence is not capability evidence. Register this profile as Chat Completions unless separately proven. |
| Limits/capabilities | VS Code example declares tools, streaming and token counts. | Per-model context, output, tool calling, streaming and usage behavior. Client declarations do not enable missing backend features. |
| Cost and data handling | Not established by these setup instructions or the public API description. | Charging basis, quota, upstream routing, retention and data-use terms. |

Use the authenticated model list to select the exact upstream ID, but do not assume the standard Models API supplies context/output limits. Confirm those from the gateway's model/operator information and test the selected configuration.

### Cost is independent of network location

Under the owner's 2026-11-29 [ruling](MODEL-CONNECTIONS.md), **"local" means no per-token charge**, not that inference remained on the Mac.

- The supplied service uses a non-loopback HTTPS gateway connection. Its address does not establish where its backend models run.
- Whether a gateway deployment is free, internally metered or charged per token must be confirmed. Do not assume a frontier tier, free access or a paid public API.
- Record cost category and network/upstream identity separately. Apply standing grants and monthly/per-task spending caps to per-token endpoints; unknown charging cannot justify an unlimited grant.
- Preserve the required repository classification and endpoint ceiling. This is not a new promise of privacy from using either loopback or a corporate gateway.

## URL and credential mapping

| Client | URL setting | Credential reference |
|---|---|---|
| VS Code Custom Endpoint, model `url` | Full route, e.g. `https://inference.example.com/v1/chat/completions` | Keep VS Code's generated `${input:chat.lm.secret.<generated-secret-id>}` reference. |
| OpenCode OpenAI-compatible provider, `settings.baseURL` | API root, e.g. `https://inference.example.com/v1` | Name a dedicated environment credential such as `INFERENCE_API_KEY`; do not copy the VS Code secret placeholder. |
| Planned Warden endpoint entry | API style `openai-chat`, root above, exact gateway model and credential reference | Trusted transport resolves the secret outside prompts and candidate execution. This is a design profile, not currently accepted Warden configuration. |

Do not pass the full `/chat/completions` URL as the OpenCode API root: the compatible provider builds the request path from the root. Conversely, preserve the full model URL in the supplied VS Code setup.

VS Code's extension, model picker, secret inputs and generated configuration belong to VS Code. Warden deliberately launches OpenCode with separate configuration/state and a scrubbed environment. Neither the model selection nor the key is inherited.

### A context-limit trap in the supplied VS Code example

VS Code documents `maxInputTokens + maxOutputTokens` as the total context allocation, unless using its alternative context-window setting. The supplied values total **144384 tokens** (`128000 + 16384`), not 128000. They are valid only if the selected gateway model/configuration supports that allocation.

OpenCode's `limit.context` represents its total context budget and `limit.output` its output cap. Do not blindly map VS Code's input value into the total or treat the example numbers as measured limits. Use confirmed values for the exact model and account for reasoning/output behavior in qualification.

## Standalone OpenCode connection template

The current official documentation uses **`providers` / `package` / `settings`**, matching Warden's configuration shape. Older examples use **`provider` / `npm` / `options`**. Do not mix them.

The documented current compatible package is `@opencode/ai/providers/openai-compatible`; Warden's historical tested configuration uses `@ai-sdk/openai-compatible`. Verify package resolution and schema against the actual installed supported OpenCode 2.x build before changing the runner. Documentation alone does not extend the historical P0 proof.

**Template only, not a drop-in Warden config.** Replace the example hostname, model ID and the two quoted limit placeholders; limit values must become JSON integers. Enable declared tool capability only after its synthetic capability test passes. The API key remains outside this file.

```json
{
  "model": "litellm-gateway/gateway-primary",
  "providers": {
    "litellm-gateway": {
      "name": "LiteLLM OpenAI-compatible gateway",
      "package": "@opencode/ai/providers/openai-compatible",
      "env": ["INFERENCE_API_KEY"],
      "settings": {
        "baseURL": "https://inference.example.com/v1"
      },
      "models": {
        "gateway-primary": {
          "modelID": "<EXACT_GATEWAY_MODEL_ID>",
          "name": "Gateway selected model",
          "capabilities": {
            "tools": true,
            "input": ["text"],
            "output": ["text"]
          },
          "limit": {
            "context": "<CONFIRMED_TOTAL_CONTEXT_INTEGER>",
            "output": "<CONFIRMED_OUTPUT_INTEGER>"
          }
        }
      }
    }
  }
}
```

`gateway-primary` is an OpenCode alias; `modelID` is what goes upstream. Record and compare the real model ID, not merely the friendly alias.

Supply `INFERENCE_API_KEY` from an operator-controlled secret source for the test process. Do not commit it, place it in a prompt, paste it into a CLI argument or dump a resolved configuration containing it into a report. A VS Code `${input:...}` reference is not an environment-variable value for OpenCode.

For an initial non-tool chat probe, declare `tools: false`; change it only after verifying a tool call/result round trip. Explicitly configure limits and capabilities rather than relying on OpenCode's catalog defaults. An unavailable endpoint/key/model must fail visibly, not select another provider.

This template tests standalone connectivity only. It does not configure Warden's grants, containment, budgets, redaction or model qualification.

## Required Warden integration

The following are observations from inspected code, not hypothetical blockers:

| Boundary | Current implementation | Required change |
|---|---|---|
| Configuration/policy | [Defaults](../../packages/warden/src/config/defaults.ts) and [effective policy](../../packages/warden/src/config/policy.ts) still require `runtime.provider=local`. | Implement the already planned endpoint registry and approval/cost/classification rules. Do not publish `runtime.endpoints` or `--endpoint` as working interfaces before implemented. |
| Provider selection | Replay can explicitly select `mlx-serve` or a separate `replay-broker` provider, and checks the resolved model, provider and loopback URL. | Add approved-endpoint policy and independently verified upstream identity before live use or qualification. |
| Authentication | The runner's `/models` health probe sends no key; generated configuration and rebuilt environment do not supply a gateway credential. | Authenticate discovery and inference consistently; reject missing credentials before inference, without logging secret values or exposing them to tool processes. |
| Network boundary | [Seatbelt](../../packages/warden/src/runner/seatbelt.ts) allows selected loopback TCP ports, not arbitrary HTTPS/DNS. The runner also rejects non-loopback configuration. | Preserve deny-default containment. The existing endpoint design proposes a trusted loopback forwarder holding the key and connecting only to the exact approved HTTPS upstream, with normal certificate validation and no unapproved redirects. |
| Tools/verification | Harness tools and candidate verification run under bounded capabilities; worker environments must not contain credentials. | Keep model-transport access separate from candidate-code network access. Putting a key in the harness environment alone is not proof that its child tools cannot read it. |
| Replays/records | Existing provider behavior is covered in [runner tests](../../packages/warden/test/opencode-runner.test.ts); prior proofs cover their named local setup. | Add selected-endpoint positive/negative tests and qualify the exact gateway model/configuration under [ADR 0022](../adr/0022-new-model-starts-paused.md). Record endpoint, model, route, cost category and configuration provenance. |

A broker is a transport boundary, not a second inference stack: it must not rewrite unapproved models, fail over, or hide the upstream behind the `mlx-serve` identity. The experimental replay selector does not itself enforce the broker's upstream behavior or prove its asserted upstream. It is not a substitute for approved-endpoint policy or model qualification.

For a trusted broker in an experiment, use `replay --runner opencode --inference-backend broker --model-url <loopback-api-root> --model-id <exact-id>` and set `WARDEN_REPLAY_UPSTREAM` to its HTTPS upstream root. Supply a confirmed context window. An output cap is optional and should not be confused with the model's output capability. The broker owns authentication; do not put credentials in the URL or command. Reports identify this as an experimental broker replay and cannot qualify it. The default remains `mlx-serve`. A deployment-specific broker, its configuration, and its reports must be kept in the operator's Git-ignored local storage.

The [quickstart](../quickstart.md) remains the MLX-capable executable's setup path; the broker selector is limited to experimental replay.

## Acceptance evidence before use

Start with synthetic requests containing no source, private issue text or credentials in message content. Discovery and basic Chat were exercised as recorded above; the following checks remain requirements for endpoint qualification.

1. **Discovery and identity:** authenticated model listing includes the exact selected ID; configured, resolved, requested and returned identities agree or follow an explicitly documented gateway alias mapping. No silent substitution. Missing key/unknown model yields a visible failure.
2. **Basic Chat:** a minimal non-streaming request produces a spec-shaped completion. Confirm normal HTTPS certificate validation and the expected request route.
3. **Streaming:** observe valid SSE deltas, completion termination and usage where supported/required. A usage-only final chunk can have empty choices; do not require a finish reason in that chunk. A truncated/error stream is never accepted as success.
4. **Tool capability:** for tasks requiring tools, prove a synthetic tool schema, structured tool call with correlated ID/arguments, tool result and final answer; include streamed argument assembly and batched calls where supported. Declaration in a client config is not evidence.
5. **Limits and sampling:** confirm input/total/output allocation, reasoning behavior and accepted request fields. Do not forward MLX-specific `top_k`, `min_p` or `repetition_penalty` settings automatically. Unsupported fields fail visibly; they are not silently discarded.
6. **Failures and accounting:** use controlled fixtures or operator-approved tests for auth denial, unavailable/unknown model, quota/rate denial, timeout, stream interruption and cancellation. Record usage and any in-flight cost uncertainty; bound retries so they cannot multiply spend beyond the grant. Do not deliberately overload the live gateway.
7. **Containment and secrets:** prove only the approved transport can use the credential and reach its upstream; prompts, transcripts, error reports, candidate tools and verification workers cannot read the key. Test refusal of other hosts, redirects and lookalike endpoints without transmitting real secrets to them.
8. **Selection/recovery:** MLX still works unchanged when selected. Gateway failure preserves pending work and reports the affected endpoint; it never falls back to MLX or another model. A switch is an explicit new selection under policy.
9. **Quality/protocol scope:** run the existing replay bar for the exact model/configuration before auto-merge eligibility. Chat support grants no automatic Responses/Messages capability; run each protocol's decided conformance checks separately.

## Remaining operator facts

- Exact model IDs available to the access key.
- Confirmed context/output limits and tool/streaming capabilities for the selected model.
- Cost basis, quotas and any required monthly/per-task grant values.
- Permitted repository classifications and gateway retention/data-use terms.
- Whether any protocols beyond Chat are actually enabled and conformant.

These are configuration/qualification inputs, not reasons to abandon mlx-serve or invent a new harness. No secret needs to be supplied in chat to finish this design.
