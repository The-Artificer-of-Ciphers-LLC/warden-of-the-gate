# Triage is a factory built-in task; no repo-supplied commands

- **Status:** Draft; confirmed by @trek-e on 2026-11-26 (Triage is a Warden built-in, not a reused maintainer skill), replacing the earlier gsd-core channel call
- **Date:** 2026-11-16 (revised from 2026-11-11)
- **Decided by:** @trek-e

## Context

The first design wrapped a command the pilot repo already had, which coupled the factory to one repo's tooling and opened an injection surface: a repo-supplied command runs inside an agent session that holds tools. The owner's direction: take what the pilot repo's triage workflow does well, and make it the factory's own.

## Decision

- Triage is a local AI factory built-in: investigate reports against current code, confirm defects with evidence, and classify kind, severity and change risk separately. Deterministic Actions Intake only routes metadata and explicit rules.
- Repositories configure built-in behavior, never executable task orchestration. Trusted, maintainer-authorized build/lint/test commands are permitted for isolated verification, not as substitute task programs.
- Features and enhancements receive a design proposal with scope, observable acceptance criteria, affected areas, blast radius, alternatives and uncertainty. Maintainer approval is required before implementation. Material design changes require renewed approval.
- Triage proposes validated state/label intents through the shared serialized writer. It never advances a completed-review marker.

## Consequences

- Confirmed unclaimed bugs within authority can become implementation-ready; an active contributor claim does not.
- Implementation requires appropriate fail-before/pass-after evidence: static checks for structural defects, dynamic reproduction for behavioral defects. Test count is not proof of correctness.
- Confirmation quality is measured in replay and live outcomes; uncertainty escalates rather than becoming an unsupported confirmation.
- The factory's task surface is closed: what it does is known, reviewed and versioned with the package.

## Amendment (2026-12-29, proposed): what the maintainer's triage command does now

The command this built-in learned from was rewritten in December ([comparison](../research/COMMANDS-REVALIDATION-2026-12-29.md)). Four of its rules are taken as proposed text in PRD §5: the record says how a cause was checked, a flagged duplicate is settled by cause, an issue with several unrelated defects is split, and each issue is judged against the base as it is. A second, fresh check of the cause is a replay arm. The command also starts the built program to reproduce a defect; Warden's Triage only reads, and the frozen test of [ADR 0014](0014-frozen-acceptance-tests.md) is where the failure is shown before any fix.
