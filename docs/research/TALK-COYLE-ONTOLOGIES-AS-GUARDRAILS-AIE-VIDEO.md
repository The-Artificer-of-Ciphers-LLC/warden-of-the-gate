# Talk Research: "Ontologies as Guardrails for Agents" — Frank Coyle, UC Berkeley

**Researched:** 2026-11-30.
**Status:** Research complete; the resulting PRD and ADR amendments are **proposed**, not owner decisions or implementation claims.

## Source and transcript provenance

- [Video, AI Engineer](https://www.youtube.com/watch?v=438fSpJ-FjE): published 2026-11-29, length 26:36, according to the public YouTube metadata.
- The complete available English auto-generated transcript was retrieved and read through YouTube's public **Show transcript** interface on 2026-11-30, from the first speech at 0:13 to the closing segment at 26:19. Direct caption-URL requests had returned empty bodies; the normal browser interface worked without authentication or bypassing access controls.
- This note contains original summaries and timestamp links, not a transcript copy. No explicit licence permitting republication was established. ASR mishears technical names; the specifications below establish their spelling and semantics. Audio and slide details not represented in captions were not independently checked.
- This is a separate upload from the two videos analysed in the [earlier Coyle note](TALK-COYLE-ONTOLOGIES-AS-GUARDRAILS.md). Their overlapping themes are not independent experimental evidence.

## What this talk says

These are summaries of the speaker's argument, not independently established performance results.

| Time | Argument |
|---|---|
| [1:45–3:17](https://www.youtube.com/watch?v=438fSpJ-FjE&t=105s) | Combine probabilistic model reasoning with explicitly represented domain knowledge and logical constraints outside the model. |
| [7:27–11:21](https://www.youtube.com/watch?v=438fSpJ-FjE&t=447s) | Application code executes a model's proposed tool call. Treat the loop as data flow, with checks on tool inputs and the meaning of returned results at the intervening boundaries. |
| [11:36–13:02](https://www.youtube.com/watch?v=438fSpJ-FjE&t=696s) | Harness hooks provide interception points, including before and after tool use. The speaker cautions that their interfaces change. |
| [13:27–16:13](https://www.youtube.com/watch?v=438fSpJ-FjE&t=807s) | Agree on terms and synonyms before defining classes, relationships, actual facts and constraints. A shared vocabulary avoids apparently reasonable but incompatible interpretations. |
| [16:21–20:20](https://www.youtube.com/watch?v=438fSpJ-FjE&t=981s) | Reuse relevant vocabularies rather than invent everything. OntoExplorer is presented as an aid for discovering vocabularies from a domain description; provenance distinguishes entities, activities and responsible agents. |
| [20:28–24:04](https://www.youtube.com/watch?v=438fSpJ-FjE&t=1228s) | RDFS and OWL express class relationships and inference. Relationships also need source, creator and timing information. |
| [24:16–25:45](https://www.youtube.com/watch?v=438fSpJ-FjE&t=1456s) | Different tools address structure, graph constraints, queries, rules, policy and provenance: Pydantic, SHACL, SPARQL, SWRL, ODRL and PROV-O. |

The talk offers examples and an architectural argument, not a measured improvement in coding-agent accuracy. Its historical anecdotes, broad claims about model internals and third-party quotations are not used to justify Warden requirements.

## Primary-source checks and important qualifications

All sources below were checked on 2026-11-30.

1. **A pre-call guard and a post-call check have different powers.** Claude Code documents `PreToolUse` as able to block a call, and `PostToolUse` as occurring after success ([official hooks reference](https://code.claude.com/docs/en/hooks)). Therefore a post-call rejection cannot be Warden's protection against an already-executed forbidden operation. This verifies the interception pattern, not OpenCode support; Warden must prove the equivalent enforcement against its supported harness (ADR 0006). An observer that notices a forbidden action afterward is not a guard.
2. **SHACL does not directly validate arbitrary JSON.** The talk's shorthand at 24:59 describes shape checking of JSON, but the W3C Recommendation defines validation of an RDF data graph against a shapes graph ([SHACL abstract and introduction](https://www.w3.org/TR/shacl/)). Warden's JSON Schema plus deterministic TypeScript checks remain the simpler fit; using SHACL would require an explicit RDF representation.
3. **Inference is not authorization or input rejection.** RDFS domain and range describe class membership implied by a property, not an instruction to reject an unauthorized actor ([RDF Schema §§3.1–3.2 and §4](https://www.w3.org/TR/rdf-schema/#ch_domain)). OWL also does not assume that differently named individuals are different; equality can be inferred ([OWL 2 Primer §§4.6–4.7](https://www.w3.org/TR/owl2-primer/#Equality_and_Inequality_of_Individuals)). Warden must not infer that a claimant is a maintainer or merge two GitHub actor identities to satisfy a constraint.
4. **A query checks the represented graph, not reality independently.** SPARQL is an RDF query language; `ASK` tests whether a query pattern has a solution ([SPARQL 1.1 §16.3](https://www.w3.org/TR/sparql11-query/#ask)). A graph containing a model-authored assertion that tests passed is not trusted test evidence merely because a query returns true.
5. **Provenance is a useful conceptual model without adopting RDF.** PROV-O distinguishes an entity, an activity using/generating it, and an agent responsible for the activity; derivation and qualified relationships describe lineage ([PROV-O §§3.1–3.3](https://www.w3.org/TR/prov-o/#description-starting-point-terms)). It does not certify truth. Warden can express the necessary lineage in existing records without a PROV-O runtime or export format.
6. **OntoExplorer remains a discovery example, not a dependency recommendation.** The demonstration at 18:33 describes finding existing terms from a supplied domain description. The linked [speaker site](https://www.frank-coyle.ai/) and [teaching site](https://www.codesupreme.ai/) were reachable, but this pass did not establish the tool's source, licence, data-handling contract or suitability for private repositories. No repository content was submitted.

## Application to Warden: reuse what exists, close precise gaps

| Lesson | Existing coverage | Proposed refinement |
|---|---|---|
| Structure is not domain correctness | PRD §3; ADR 0006; ADR 0028's rule table | Keep those contracts. Make explicit that a task-result check cannot replace a required pre-execution tool guard. |
| Check each tool boundary | PRD §3 containment; ADR 0006 capability tests | Prove denial before execution, and distinguish an invalid returned result from an unknown external outcome. Do not claim that a post-call hook undoes an effect. Amend ADR 0028 rather than introduce another policy engine. |
| Provenance belongs to relationships | PRD §7 revision-bound lookup; ADR 0029 | Material lookup relationships identify source location/revision, producing tool/version and, when derived, their source relationships and derivation rule. Keep compiler-resolved, directly extracted, heuristic and model-proposed relationships distinguishable. |
| Inference is not permission | PRD §3 numeric identities and deterministic authority | Explicitly prohibit graph inference from manufacturing approval, verification success or actor equivalence. Put this in ADR 0029 and the PRD; no ontology stack is needed. |
| Shared vocabulary first | Glossary; canonical states/facets in PRD §4 | Already covered. No new glossary synonyms, taxonomy service or separate domain database. |
| Reuse tools deliberately | ADR 0028 excludes a second rule language | Retain JSON Schema and TypeScript. No Claude-only runtime, RDF/OWL/SHACL dependency, hosted OntoExplorer integration or default resource limit is introduced. |

### Testable evidence for the proposed refinements

- A forbidden call has otherwise valid arguments, but a controlled tool spy proves its implementation was never invoked. A required guard that errors or is unavailable blocks that operation, not merely its final result.
- An allowed tool returning malformed or semantically invalid data produces a visible rejected outcome, not accepted evidence or an unmarked successful result for a downstream task. If the call may already have caused an external effect, reconcile the actual outcome instead of blindly retrying.
- A graph says that an unauthorized GitHub actor approved work: the writer still rejects the effect. Graph identity/equality inference cannot merge distinct numeric actor IDs.
- A material lookup relationship resolves to the stated source at the stated revision; a derived relationship links its premises and derivation rule/version. Stale, unsupported or heuristic context is identified, never upgraded into independently captured verification.

These are proposed additions to PRD §§3, 7 and 11 and amendments to [ADR 0028](../adr/0028-output-rules-written-once-and-checked.md) and [ADR 0029](../adr/0029-graph-lookup-for-triage-review-implement.md). They make existing trust boundaries testable; they do not establish that the current implementation meets them.
