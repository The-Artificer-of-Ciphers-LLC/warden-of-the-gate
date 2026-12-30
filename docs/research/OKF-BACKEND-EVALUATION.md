# Open Knowledge Format: backend suitability

> **Superseded in part on 2026-12-19 by [ADR 0038](../adr/0038-warden-is-the-maintainer-in-a-three-role-factory.md).** The owner ruled OKF the documentation engine for the knowledge the factory shares, and Atlas reads it. The finding below that OKF is not a database, a ledger or a recovery format still holds.

**Researched:** 2026-11-30.
**Status:** Evaluation and recommendation only. No format adoption, implementation, or PRD/ADR decision is implied.

## Recommendation

**Keep the existing GitHub state protocol and local JSON/JSONL stores for the MVP. Do not adopt OKF as the backend database or recovery format.**

Open Knowledge Format (OKF) is a Markdown-and-YAML knowledge interchange format, not a storage engine. Its best potential fit is an **optional, generated, read-only view of maintainer decisions, rationale and evidence references**. It is not a replacement for the canonical ledger, durable intents/receipts, local journal, accepted decision records, or declarative authority.

Do not add it merely to make records readable: the existing JSON export plus a plain Markdown report can do that. An OKF-aware consumer or a measured navigation/retrieval benefit would justify evaluating the additional format.

## Sources and evidence limits

The external research used primary specifications and reference source; the backend comparison inspected Warden's implementation. No packages were installed, reference code executed, retrieval benchmark run, or production reliability established.

- [Requested guide, okf.md](https://okf.md/): an explanatory guide, not the normative specification.
- [Guide's specification page](https://okf.md/spec/): describes itself as an annotated developer walkthrough, says it annotates v0.1 while v0.3 is current, and identifies the official specification as normative. Its homepage links to the separate [guide/skill source](https://github.com/fabricioctelles/skills/tree/f8d0b31be311f064d1210c3995ac6946edb394f8/skills/okf-open-knowledge-format).
- [Normative specification, v0.3, pinned commit](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md).
- [Official source tree at the same commit](https://github.com/open-knowledge-format/open-knowledge-format/tree/527e81aff55992be21507e97004286789126f88c): reference implementation, tests, skills and package metadata.
- [Official licence at the same commit](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/LICENSE.md): Apache-2.0.
- [Google Cloud announcement](https://cloud.google.com/blog/products/data-analytics/introducing-okf-v0-3): motivation and examples, not additional storage guarantees.

The specification and source were inspected at [commit `527e81aff55992be21507e97004286789126f88c`](https://github.com/open-knowledge-format/open-knowledge-format/commit/527e81aff55992be21507e97004286789126f88c), dated 2026-11-18. The [repository](https://github.com/open-knowledge-format/open-knowledge-format) had no releases or tags at review time. The research did not establish production adoption, a governance/release commitment, an official TypeScript implementation, or a language-neutral conformance fixture suite. These are bounded research findings, not proof that no such work exists elsewhere.

## What OKF actually supplies

All normative findings below refer to the pinned specification, not claims made by the guide or announcement.

| Property | Verified meaning | Consequence for Warden |
|---|---|---|
| Representation | A directory of Markdown concepts with YAML frontmatter; only a non-empty `type` is required. `index.md` is optional. | Useful for readable knowledge, insufficient as a Warden record schema. |
| Extensibility | Types are free strings. Consumers accept unknown types/keys; modifying producers preserve unknown keys. Producer-specific keys use `x-<producer>-<name>`. | Warden still needs its own closed validation for operational data. Generic OKF conformance does not validate approvals or bindings. |
| Identity | A concept is identified by its mutable file path; `resource` can supply an optional URI. | Retain stable Warden identities independently of paths and renames. |
| Relationships | Standard Markdown links are directed but untyped; broken links must be tolerated. Typed relationships are deferred. | Not a substitute for ADR 0029's revision-bound, typed relationship evidence. |
| Provenance | `sources`, `generated` and `verified` describe lineage and advisory trust signals. Actor identifiers such as `human:` and `process:` are opaque text. | These are useful presentation fields, not authenticated maintainers or verified writer receipts. |
| Freshness | Staleness, status and supersession are signals, not enforcement. Retired concepts can remain as deprecated files. | Neither stale evidence rejection nor privacy deletion comes from the format. |
| History | `log.md` is date-grouped prose, newest first. | It is not a write-ahead log, receipt stream or tamper-evident audit protocol. |
| Versioning | Before 1.0, minor versions can break compatibility; unknown versions receive best-effort reading. | Pin an exporter profile and review upgrades. Do not apply permissive reading to authority-bearing records. |
| Storage | Storage, serving and query infrastructure are explicit non-goals. | No database, transaction manager, index or query engine is supplied. |

The specification does **not define** atomic multi-file writes, concurrent-writer coordination, crash recovery, idempotent submission, canonical bytes, signature verification, referential integrity, redaction, retention or purge. This is not a claim that those features are impossible around OKF; supplying and proving them would remain Warden's responsibility.

The optional Attested Computation design introduces references to consumer-side runtime/executor/attester code, while leaving protocols and verdict formats unfinished. It is not needed for a read-only knowledge export and should not be enabled as part of one.

### Reference implementation versus guarantees

The inspected reference agent is a Python proof of concept, not a mature TypeScript backend component. Its [package metadata](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/pyproject.toml) requires Python >=3.11 and dependencies including Google ADK, BigQuery, PyYAML and Pydantic. A text-based format does not imply a dependency-free agent implementation.

Reference-code observations at the pin:

- The [YAML parser](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/src/reference_agent/bundle/document.py) handles timestamp coercion specially. It and the [generation validator](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/skills/okf-generate/scripts/validate.py) differ on duplicate-key rejection.
- That parser's serialization re-dumps YAML and normalizes body newlines. [Tests](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/tests/test_document.py) establish semantic round-tripping, not canonical or byte-identical serialization.
- The inspected [bundle writer](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/src/reference_agent/tools/bundle_tools.py) uses direct text writes rather than a temp-file/rename/fsync/lock protocol.
- Those reference-agent unit tests do not establish interoperability across parsers or crash-safe concurrent mutation.

These are observations about that implementation, not requirements that every OKF tool behave the same way. None establishes a safe replacement for Warden's journal or signed/canonical JSON envelopes.

### Guide claims require qualification

The pinned v0.3 specification takes precedence over the requested guide:

- Its conformance section has two rules, not the guide's older three-rule description.
- Root `index.md` is optional, not mandatory.
- Pre-1.0 minor releases may break compatibility; semver is not a no-migration promise.
- Free-form `type` does not itself guarantee deterministic routing.
- The normative repository is Apache-2.0; do not rely on an MIT description in a guide for licensing.
- Statements that multiple agents can edit a corpus do not establish concurrency or recovery guarantees.

No measured reduction in hallucination or improvement in Warden retrieval was established.

## Fit against Warden's actual backend

The existing approach is already readable structured data plus an application-specific integrity and recovery protocol. JSON itself does not provide canonicalization, authorization or durability; the surrounding code supplies particular properties.

| Backend area | Existing behavior inspected | OKF assessment |
|---|---|---|
| Canonical issue/PR state | [ADR 0012](../adr/0012-serialized-actions-state-writer.md) places the canonical ledger in GitHub; labels are a projection. | **Do not replace.** A writable knowledge bundle must not become a competing ledger. |
| Intents, receipts and ledger envelopes | [Protocol](../../packages/warden/src/writer/protocol.ts) wraps canonical JSON in Markdown comments, derives operation IDs from canonical content and supports an optional ledger HMAC. | **Do not replace.** Changing representation affects parsing, hashes, integrity and compatibility, not just formatting. |
| Local recovery journal | [Journal](../../packages/warden/src/writer/journal.ts) appends JSONL with an explicit fsync per record, records pending work before network submission, and reconciles matching trusted receipts. | **Do not replace.** Markdown knowledge files and `log.md` do not supply these semantics. |
| Maintainer decisions | [Instance storage](../../packages/warden/src/storage/instance.ts) keeps repository-isolated `decisions.jsonl`, deduplicated by approval ID and decision. [DecisionRecord](../../packages/warden/src/approvals/approvals.ts) retains actor, source, timestamp, decision and binding/policy digests. | **Possible derived view only.** Keep accepted structured records; OKF provenance cannot authorize decisions. |
| Retro evidence | [Gathering](../../packages/warden/src/retro/gather.ts) includes windowed decisions and all historical denials, including those without reasons. [Retro validation](../../packages/warden/src/retro/slice.ts) checks old-ruling citations and newer evidence for reconsideration. | **Do not substitute generic retrieval.** It could omit a denial or lose bindings. Packet-local `dN`/`nN` IDs are citations, not durable record identities. |
| Code graph lookup | [ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md) proposes independently evaluated revision-bound lookup and relationship provenance. | **Not an implementation of that proposal.** Untyped tolerant links supply neither compiler resolution nor evidence validity. |
| Export and privacy | [Data operations](../../packages/warden/src/data/data.ts) already export a versioned, explicitly scoped JSON bundle with redaction, confirmation and exclusive creation; decision purge needs extra confirmation, and pending recovery is protected. | **Plausible optional one-way export.** Reuse those controls rather than create a second privacy path. |
| Standing authority | [ADR 0010](../adr/0010-yaml-business-rules.md) separates deterministic standing orders from learned proposals. | **Do not replace.** Knowledge prose, trust badges and inferred links cannot grant authority. |

The storage implementation uses protected per-instance directories/files and temp-file/rename JSON snapshots. **Only the journal was observed to fsync each record**; do not infer database-wide transactional durability from either that code or its use of JSONL. The serialized GitHub writer is likewise not a distributed database transaction or compare-and-swap facility.

The existing [data-operation tests](../../packages/warden/test/data-upgrade.test.ts) describe scoped export, redaction, overwrite refusal, protected decisions and preservation of pending recovery. They were read, not executed for this documentation-only evaluation.

## Where it could help

1. **Human-browsable decision memory:** one generated page per decision with rationale, source links and explicit binding metadata; index pages could connect related rulings.
2. **Portable context for an actual OKF consumer:** share the permitted subset of repository knowledge without teaching that consumer Warden's internal JSON layout.
3. **Inspectable provenance presentation:** expose generated time, original source and supersession without claiming that the format authenticates them.

These advantages are hypotheses. Warden's traced decision consumers currently read JSONL directly; no generic semantic decision-retrieval engine was found in that trace. Adding a format alone will not improve retrieval, context selection or model accuracy.

| Alternative | What it solves without OKF |
|---|---|
| Existing JSON/JSONL and JSON export | Preserves current record shapes and consumers with no new parser/profile. |
| A generated plain Markdown report | Gives maintainers readable rationale and source links with less format-specific work. |
| OKF derived export | Adds a standardized knowledge envelope only if another consumer actually uses it. |
| A database/index, if measured scale requires one later | Addresses querying, indexing or transaction needs; evaluate separately because OKF does not supply these. |

## Bounded pilot, only if a real consumer appears

This is an evaluation proposal, not MVP scope or an approved implementation.

### Boundary

- Generate a **read-only, one-way projection** from explicitly selected accepted records. Never import it back as workflow state, policy or approval.
- Preserve `approvalId`, decision, source, actor, timestamps, policy/evidence/revision bindings and original record references. Use namespaced extension fields where needed; file paths and Retro citation IDs are not authoritative identity.
- Include a root `index.md` with `okf_version: "0.3"` for the chosen profile. Include only licence information the exporter is entitled to assert.
- Mark generation honestly, e.g. `process:warden-export`. Do not manufacture human `verified` claims from a model summary.
- Preserve denials without reasons and avoid silently deprecating prior denials. Explicit export scope must not be confused with completeness for an authorization decision.
- Keep the output untracked by default and treat it as untrusted text. Do not follow links, execute referenced code or accept `verified`/`status` as authority.

### Acceptance evidence

1. **Record fidelity:** fixture comparison shows zero omitted or changed selected record identities, decisions, actors, timestamps, source references or binding fields, including historical denials and missing reasons. Any summaries are visibly derived, not source records.
2. **Trust separation:** forged `verified` fields, edited Markdown and substituted links cannot change a writer decision; existing runtime consumers remain on their current sources.
3. **Privacy parity:** selected scopes, explicit confirmation, credential redaction and refusal to overwrite match existing export behavior. Managed generated copies are included in purge planning; external copies and Git history cannot be promised deleted.
4. **Parser safety:** reject unsafe output paths, traversal and escaping symlinks; cover ambiguous YAML, duplicate keys and custom tags before introducing any reader. Do not add a generic importer to prove an exporter.
5. **Compatibility:** pin the specification/profile and record the upgrade review; a failed export leaves current records and consumers unchanged.
6. **Measured value:** on the same fixed decision-lookup questions and source records, compare existing JSON access, plain Markdown and OKF. Require zero missed relevant denials, correct source/binding citations, and a pre-agreed improvement in lookup time or context cost. Set the improvement threshold before running the experiment.

Stop if there is no actual OKF consumer, plain Markdown performs equally well, retention cannot be handled honestly, or the proposal needs OKF to become authoritative state, a queue or a byte-canonical signed protocol.

## Planning impact

**No PRD or ADR adoption amendment is warranted by this evaluation alone.** Keep MVP storage scope unchanged. If a concrete consumer and measured pilot justify it later, describe OKF as a derived export/projection beside the existing data controls, not as the backend data-management architecture.
