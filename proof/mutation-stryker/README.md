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

## Dependency overrides (2026-12-09)

Owner ruling 2026-12-09 (MVP plan, decision D5): fix the Dependabot alerts on this proof's lock file (#274 to #279) with npm
`overrides` and rerun the proof, rather than dismiss them. Stryker 10.1.1 pins the vulnerable ranges (`minimatch ~10.2.4` in
core, `glob ~13.0.0` in tap-runner, `qs` 6.15.1 through `typed-rest-client`), so `package.json` overrides them to `glob`
14.0.6, `minimatch` 11.0.12 and `qs` 6.16.1. `npm audit` then reports 0 vulnerabilities (`minimatch` 11.0.8, the first
patch for #275 and #277, is itself inside a later advisory, GHSA-3924-r96c-gp9w, hence 11.0.12).

Rerun with the overrides, Linux and Node 22, uncontained half only (the contained half needs macOS Seatbelt): all four
scenarios give the same mutant totals, kills and survivors (same mutators and lines) as `results/stryker-run.json`. The
contained half on macOS is still to be rerun with `npm install && node run.ts` here; until then `results/stryker-run.json`
is the run before the overrides.
