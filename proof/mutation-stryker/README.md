# Proof: Warden's mutation check against a real Stryker (W-32, issue 92)

`node run.ts` (after `npm install` here; macOS, Node 26) runs a tiny fixture project through a real
`@stryker-mutator/core` 10.1.1 with the `tap` test runner, two ways per scenario, and writes
[`results/stryker-run.json`](results/stryker-run.json):

- **Uncontained**: Stryker is spawned directly with the `--mutate` argument Warden builds
  (`mutateArg`), and Warden judges the real report (`evaluateReport`).
- **Contained**: Warden's own `runMutation`, which runs the tool inside the Seatbelt boundary.

What the run showed (the numbers are in the results file):

1. Stryker exits 0 while mutants survive, so the exit code cannot be the gate (ADR 0016 note on
   `thresholds.break`). Warden's judgement of the report finds the survivors.
2. A `NoCoverage` mutant and an inline `// Stryker disable next-line all` mutant (`Ignored`) are survivors.
3. Warden used to write a one-line change as `file:N`. Stryker reads that as a glob, matches no file and
   mutates nothing, which would pass silently. It is now written `file:N-N`, and the one-line scenario mutates that line.
4. Inside the boundary Stryker needs a loopback worker pool: it listens on an ephemeral loopback port for its
   worker logs and its workers connect to the name `localhost`. By default the boundary denies both (`listen EPERM`).
   Owner decision (2026-12-06): the mutation check, and only it, runs with `loopbackServices` (loopback bind, inbound and
   outbound on any port, `mach-lookup` of `com.apple.system.opendirectoryd.libinfo`, read of `/etc/hosts`). With it the
   contained run above is `ok` and matches the uncontained one. Stryker's own exit code is not trusted either way:
   Warden judges the report (a teardown `kill` can still make the tool exit 1 with a complete report).
