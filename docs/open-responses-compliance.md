# Checking an Open Responses endpoint with the compliance tool

Warden's per-scan preflight (`packages/warden/src/runner/conformance.ts`) probes each registered endpoint in its own API style before any item work starts. For `openai-responses` those probes are Warden's own, partial reading of the Open Responses shape. They are not the Open Responses compliance tool. Per the 2026-11-29 ruling in [MODEL-CONNECTIONS](research/MODEL-CONNECTIONS.md), the upstream compliance tool is run as a manual or CI proof, outside Warden. Warden never runs it and never downloads it.

## Run it

The tool is third-party code. Run it only with the repository owner's explicit consent, in a scratch directory outside this repository.

- Source: `https://github.com/openresponses/openresponses`. The repository has no release tags, so the version is a commit. Pinned: `dce9ddb91921427c2ba06901c7dfaf0cc7056799` (2026-10-29). Raise the pin deliberately and record the new commit here.
- Needs [Bun](https://bun.sh). Its API-key flag is required, so pass a throwaway value if the server ignores keys.

```bash
git clone https://github.com/openresponses/openresponses.git
cd openresponses
git checkout dce9ddb91921427c2ba06901c7dfaf0cc7056799
bun install
bun run test:compliance --base-url http://127.0.0.1:11234/v1 --api-key "$OPENRESPONSES_API_KEY" --model <served model id> --json > results.json
```

Use the same base URL and model id as the endpoint entry in `runtime.endpoints`. The tool sends its requests to that server, so run it only against an endpoint you control or have approved.

## Read the result

- Exit code `0`: no test failed. Exit code `1`: at least one test failed.
- With `--json`, `summary` holds `passed`, `failed`, `skipped` and `total`. Each entry in `results` has an `id`, a `status` (`passed`, `failed` or `skipped`) and, for a failure, `errors`.
- A skipped test is not a pass. Record which tests were skipped (for example image input on a text-only model) next to the commit pin.
- Add `--filter basic-response,tool-calling` to run chosen test ids; `--verbose` prints the failing request and response.
- Each request has a 30-second deadline set by the tool. A slow local model can fail a test on that deadline alone; a failure whose error is a timeout is not a conformance finding.

## What this proves and what it does not

A clean run shows the server's `/v1/responses` replies satisfy the Open Responses schemas at the pinned commit. It does not replace the preflight: the preflight still runs once per scan, and its report goes in the run record.
