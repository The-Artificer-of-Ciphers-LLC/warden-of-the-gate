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
4. **Open, needs the owner:** inside the boundary Stryker does not run (`listen EPERM`). It listens on an
   ephemeral loopback port for its worker logs, and its workers connect to the name `localhost`. The boundary
   allows only fixed approved ports and denies name resolution. In a one-off profile (not in the product) these
   three additions made it write a complete report: loopback `network-bind`, `network-inbound` and `network-outbound`
   on any port; `mach-lookup` of `com.apple.system.opendirectoryd.libinfo`; and read of `/etc/hosts`. Stryker still
   exited 1 there (its teardown `kill` of its workers is denied by `signal (target self)`), which Warden does not mind
   because it reads the report, not the exit code. Until the owner decides on these additions, a configured real
   Stryker ends as `failed-to-run` and blocks the attempt with "wrote no report": safe, never a pass.
