# Moving the lookup code to TypeScript 7: design and measured results

**Domain:** Migrating `packages/warden` (lookup tier, review context pack) and `proof/p0-runtime` (P0 lookup proof) from `typescript@6.0.3` to `typescript@7.0.2`, as the owner decided. Dependabot PRs #211 (`packages/warden`) and #209 (`proof/p0-runtime`) bump the pin and break, because both packages import the TypeScript 6 JavaScript compiler API.
**Researched:** 2026-12-05, against `main` at `231a6bf`. Primary sources only: the published `typescript@7.0.2` tarball and its `@typescript/typescript-darwin-arm64@7.0.2` binary from the npm registry, the `microsoft/typescript-go` source at tag `typescript/v7.0.2` (commit `2bd066d87f5bafd315be9f40889d0a60b9e58e0b`, the same commit as the tarball's `gitHead`), the `typescript@6.0.3` source it is compared with, and measured runs. Claims marked **measured** come from running both versions side by side (method under "Reproduce").
**Confidence:** HIGH for what the package exports and what was measured. Anything not checked is marked **UNVERIFIED**.

> **Status:** the owner chose to redesign the lookup on TypeScript 7 (not `@typescript/typescript6`, not a 6.x pin), accepting changed results only where measurement shows them equal or better. This note records the API gaps, the design that closes them, and every measured difference with a better / equal / worse call.

## Verdict

TypeScript 7 does not ship the TypeScript 6 compiler API. The `typescript@7.0.2` root export holds only the version string. Its programmatic API is an IPC client under `typescript/unstable/*` that spawns the native `tsgo` binary. It can open a project from a tsconfig, route every file read through JavaScript callbacks (so the snapshot sandbox still works), parse the AST, resolve symbols and find all references. It has no go-to-definition, no go-to-implementation, no program from bare options, no `moduleResolution: node10` and no `isFunctionLike`.

All five are closed in this branch without TypeScript 6:

1. **Program from options:** a synthesized tsconfig, served from memory through the `fs.readFile` / `fileExists` callbacks at a path that does not exist on disk.
2. **Definitions and implementations:** rebuilt in `packages/warden/src/lookup/ts7.ts` from the checker, the AST and find-references, following the TypeScript 6 language-service code branch by branch.
3. **`node10`:** replaced by `bundler`, the closest supported resolution by measurement.
4. **`isFunctionLike`:** the same SyntaxKind set as TypeScript 6, by name.

On the 32 P7 gsd-core pull requests the review outcomes (defect region in the pack, later-fix files cited) are equal in 32 of 32. 28 packs are byte-identical; the other 4 lose only definition items that TypeScript 6 produced for the undeclared Node global `process` (below). The P0 lookup proof passes 21/21 with the same observed values as the committed TypeScript 6 run.

Not every difference is equal or better. A few come from the TypeScript 7 checker itself, which computes contextual types differently, and Warden cannot reproduce them without reimplementing the checker:
- in `packages/warden`, 26 of 6761 definitions and 11 of 3597 reference queries;
- in gsd-core, 6 of 1709 reference queries.

They are classified **worse** below. None changes a P7 outcome. Whether to accept them is an open owner question.

## What 7.0.2 exports

| Fact | Source |
|---|---|
| `"exports"` maps `.` to `./lib/version.cjs`. Other entry points: `./unstable/sync`, `./unstable/async`, `./unstable/fs`, `./unstable/proto`, `./unstable/ast` and subpaths (`is`, `factory`, `utils`, `scanner`, `visitor`, `clone`). | `typescript@7.0.2/package.json` (`npm pack typescript@7.0.2`) |
| `lib/version.d.cts` declares only `version` and `versionMajorMinor = "7.0"`. There is no `createLanguageService`, `readConfigFile`, `sys`, `createProgram`, `getPreEmitDiagnostics` or `flattenDiagnosticMessageText`. | `typescript@7.0.2/lib/version.d.cts` |
| The compiler is a native binary from a per-platform optional dependency (`@typescript/typescript-darwin-arm64` and 19 others). Lib `.d.ts` files ship inside that package's `lib/`. | `package.json` `optionalDependencies`; **measured**: the read callback received `node_modules/@typescript/typescript-darwin-arm64/lib/lib.es2022.full.d.ts` |
| `API.updateSnapshot({ openProjects })` returns a `Snapshot`; `Snapshot.getProject(tsconfig)` yields a `Project` with `compilerOptions`, `rootFiles`, `program` and `checker`. `UpdateSnapshotParams` has no field for compiler options or a root-file list. | `dist/api/sync/api.d.ts:23-130`, `dist/api/proto.d.ts:48-95` |
| `APIOptions.fs` hooks `readFile` (string = content, `null` = missing with no fallback, `undefined` = real file system), `fileExists`, `directoryExists`, `getAccessibleEntries` and `realpath`; `unstable/fs` exports `createVirtualFileSystem(files)`. | `dist/api/fs.d.ts:1-21`, `dist/api/options.d.ts` |
| `Checker` offers `getSymbolAtLocation`, `getAliasedSymbol`, `getResolvedSignature`, `getShorthandAssignmentValueSymbol`, `getContextualType`, `getTypeAtLocation`, `getPropertyOfType` and `getReferencedSymbolsForNode`. The server's method list has no definition or implementation request. | `dist/api/sync/api.d.ts:207-298`; `internal/api/proto.go:57-200` at the tag |
| `getReferencedSymbolsForNode` runs the language service's find-references over every source file in the program. | `internal/api/session.go:3249-3273` at the tag |
| `Program` has `getSourceFile`, `getSourceFileNames`, and syntactic, semantic, suggestion, program and global diagnostics, per file or per program. | `dist/api/sync/api.d.ts:131-206` |
| `unstable/ast` has `node.forEachChild`, `getStart(sf)`, `parent`, `getTouchingPropertyName` and node guards, but not `isFunctionLike`, `isParameter`, `isMethodSignature` or `isDeclaration`, and no `JSDocFunctionType` kind. SyntaxKind numbers differ from 6.x. | `dist/ast/*.d.ts`; **measured** |

## Design

### Gap 1: program from options (`service.ts`, `proof/p0-runtime/src/lib/lookup.ts`)

TypeScript 7 builds projects only from tsconfig files, so Warden writes one in memory and serves it through the `fs` callbacks:

- **Precise tier:** `tsconfig.warden-precise.json` = `{ extends: "./tsconfig.json", compilerOptions: { plugins: [], noEmit, composite: false, incremental: false, tsBuildInfoFile: null, skipLibCheck } }`, the same overrides as before. `references` are not inherited through `extends`, as TypeScript documents for tsconfig inheritance. A repository tsconfig with a JSON syntax error (a parsing diagnostic below 2000) gives no precise tier, as before.
- **Inferred tier:** `tsconfig.warden-inferred.json` = `{ compilerOptions: INFERRED_OPTIONS, files: [<JS outside the precise program>] }`.
- **Sandbox:** paths inside the snapshot are answered from the snapshot (no symlinks followed), the bundled lib directory falls through to the real file system, and everything else is missing. The synthesized names avoid any file in the snapshot.
- **P0 proof checks G15-G17:** `optionsDiagnostics()` serves a synthesized tsconfig the same way and reads `Program` diagnostics (pre-emit set for G15/G16; per-file suggestions for G17).

Is it documented? **Not in prose.** The callbacks and `createVirtualFileSystem` are typed public exports (`dist/api/fs.d.ts`), and typescript-go's own API tests open a virtual `/tsconfig.json` this way (`_packages/native-preview/test/sync/api.test.ts:51,89-117` at the tag). There is no README or doc page that says so.

### Gap 2: definitions and implementations (`packages/warden/src/lookup/ts7.ts`)

The typescript-go server at the tag has no definition or implementation request (`internal/api/proto.go:57-200`). `Ls` rebuilds them:

- **`definitionsAt`** follows TypeScript 6 `getDefinitionAtPosition` (services/goToDefinition.ts): alias skipping (`shouldSkipAlias`), the called-signature branch (`tryGetSignatureDeclaration` / `symbolMatchesSignature`), shorthand properties, object binding elements, object-literal elements through the contextual type, `getDefinitionFromSymbol` (construct and call signatures, expando filter) and the declaration-name span. Three TypeScript 7 behaviours are bridged:
  - `getAliasedSymbol` stops at a CommonJS `module.exports = { name }` shorthand; one more hop (`getShorthandAssignmentValueSymbol`) reaches the function, as 6.x did.
  - TypeScript 7 declares a CommonJS file's `module` / `exports` by the SourceFile. The 6.x answers were measured case by case and reproduced: `module` goes to the first `module` that roots an assignment target; `exports` in `module.exports = <non-object>` goes to that assignment; a bare `exports` in `exports.x = …` goes to `x`.
  - TypeScript 7 has no `getRootSymbols`, so the signature match compares the symbol's own declarations.
- **`referencesAt`** maps `getReferencedSymbolsForNode` to the 6.x `findReferences` shape. `isDefinition` follows TypeScript 6 `findReferencedSymbols` exactly: "declares the symbol at the queried node", for every group, and only when the queried node is a declaration name (`isDefinitionForReference`); queried anywhere else, 6.x left the flag unset. One reference returned in two groups is listed once, and a string-literal reference is spanned inside its quotes, as 6.x did.
- **`implementationsAt`** (P0 proof G5) collects the find-references groups whose definition is a concrete declaration (body, initializer or class) and not ambient. It covers the interface-member and abstract-member cases the proof uses. **UNVERIFIED** against the full 6.x `getImplementationAtPosition` (for example, implementations through type aliases or object literals typed by an interface); nothing in Warden calls it outside the proof.

### Gap 3: `node10` removed (`INFERRED_OPTIONS`)

TypeScript 7 rejects `moduleResolution: node10` (TS5108, **measured**). The inferred tier now uses `module: CommonJS, moduleResolution: bundler`. That choice is measured below against 6.x `node10`.

### `isFunctionLike` (`review/context.ts`)

`isFunctionLike` in `ts7.ts` is the TypeScript 6 kind set by name: MethodSignature, CallSignature, JSDocSignature, ConstructSignature, IndexSignature, FunctionType, JSDocFunctionType (no 7.x kind, so it drops out), ConstructorType, FunctionDeclaration, MethodDeclaration, Constructor, GetAccessor, SetAccessor, FunctionExpression and ArrowFunction. `isParameter` becomes `kind === SyntaxKind.Parameter`; `ts.forEachChild(n, f)` becomes `n.forEachChild(f)`. **Measured:** the function-like node sets are identical on every corpus below (0 differences).

## Measured results

The harness `proof/ts7-lookup/compare.ts` loads the 6.0.3 `CodeLookup` from `main` and the 7.0.2 one from this branch on the same directory. For every code file it compares:

- the tier of each file;
- the identifiers each AST yields;
- the function-like nodes;
- `definitions()` at every identifier;
- `references()` at every declaration or property name.

Each reference difference is split by what each side labelled `isDefinition`.

| Corpus | Files | Tiers / AST / function-like | Definitions equal | References equal |
|---|---|---|---|---|
| `packages/warden/test/lookup.test.ts` fixture (CommonJS) | 6 | 0 / 0 / 0 differences | 50/50 | 24/27 |
| P0 proof fixture `lookup-repo` (TypeScript, precise tier) | 6 | 0 / 0 / 0 | 97/97 | 61/61 |
| gsd-core `core.cjs` + test at P7 PR #577 head (inferred tier, 4 MB repo program) | 2 | 0 / 1 (below) / 0 | 3477/3497 | 1639/1709 |
| `packages/warden` `src/lookup` + `src/review` (precise tier) | 16 | 0 / 0 / 0 | 6735/6761 | 3586/3597 |
| Resolution fixture (ESM / CommonJS / `.mjs` / directory index) | 8 | 0 / 0 / 0 | 20/22 | 11/12 |
| Non-ASCII fixture (accents, CJK, astral emoji before symbols) | 2 | 0 / 0 / 0 | 9/11 | 4/6 |

Each difference, classified:

| Difference | Where | Call |
|---|---|---|
| A CommonJS `module.exports = { a, b }` shorthand now has references in the files that `require` it (gsd-core: 58 positions, for example `loadConfig` gains 16 importer sites; fixture: 2). TypeScript 6 found no cross-file reference from the shorthand. | gsd-core, fixtures | **Better** (recall; every added site is a real `require` binding of that export) |
| `const { g } = require('./m')`: definition of `g` and of `g()` go to the exported function in `m`. TypeScript 6 returned nothing for the binding and the local binding for the call. | resolution and non-ASCII fixtures (4 + 4 positions) | **Better** (points at the code that runs) |
| No definition or reference for `process`, `process.env` and `process.env.X` in JavaScript. The inferred tier has no Node types (`types: []`), and TypeScript 6 turned every `process.x = …` / `Object.defineProperty(process, …)` in any file into a declaration of a global `process`. So it answered with 113 unrelated test files for `process` and 869 sites for `env`. | gsd-core: 20 definitions, 6 references | **Better** (precision: none of those files defines anything the code uses) |
| `exports` in `module.exports = () => …`: TypeScript 6 cites the statement start (column 1), TypeScript 7 the `exports` token (column 8), on the same line. | fixture (1 reference) | **Equal** (the context pack works per line) |
| A string-literal reference (`T['key']`) was spanned one column apart. | `packages/warden` | **Equal**, and now spanned inside the quotes as 6.x did |
| An object-literal property whose contextual type comes from generic return inference (`const out: TestEntry[] = order.map((t) => ({ label, … }))`): TypeScript 6 gives the interface property (`TestEntry.label`), TypeScript 7 the literal's own property. The TypeScript 7 checker's contextual type there is the literal type (**measured** via `getContextualType`). | `packages/warden`: 24 definitions | **Worse** (the contract is one hop further away) |
| An object literal returned against a discriminated union (`({ status: 'failed-to-run', note })` as `MutationResult`): TypeScript 6 gives the matching member's property, TypeScript 7 all three members' properties (the 6.x answer included). | `packages/warden`: 2 definitions | **Worse** (less precise) |
| A property declaration that TypeScript 6 listed among the references of an object-literal property queried at its own name; TypeScript 7 counts it as a declaration of the queried symbol, so `references()` leaves it out. | `packages/warden`: 5 references | **Worse** (one site per query no longer listed) |
| Two object literals contextually typed by the same mapped type (`Record<Tier, number>`): TypeScript 6 linked their properties as references of each other; TypeScript 7 does not. | `packages/warden`: 6 references | **Worse** (6 positions) |
| Test object literals with the same property names as a returned object (`runtime`, `tier`, `overrides`), and a call argument `{ override: 'true' }` against a JSDoc `{ override?: boolean }` parameter: TypeScript 6 linked them, TypeScript 7 does not. | gsd-core: 6 references (2 underlying sites) | **Worse** |
| The 1 AST difference: TypeScript 7 yields identifiers inside JSDoc type literals (`@returns {{ path: string }}`) that the TypeScript 6 walk does not visit. | gsd-core | **Equal** for lookup (extra query positions only) |

### `bundler` versus `node16` / `nodenext` for the inferred tier

| Resolution (7.0.2) | Resolution fixture: definitions / references equal to 6.x `node10` |
|---|---|
| `bundler` | 20/22, 11/12 (the 3 differences are the `require` destructuring "better" rows above, identical under all three) |
| `node16` | 17/22, 6/12: extensionless ESM `import './lib/util'` from `.mjs` no longer resolves |
| `nodenext` | 17/22, 6/12: same as `node16` |

On the gsd-core files and the CommonJS fixture all three give identical results. `bundler` is the closest to `node10` on every corpus measured.

### End to end: P7 context packs (`proof/p7/lookup-check.ts`, 32 gsd-core PRs)

| | TypeScript 6.0.3 | TypeScript 7.0.2 |
|---|---|---|
| Defect region in pack (`regionInPack`) and later-fix files cited | baseline | equal in 32/32 |
| Packs byte-identical | | 28/32 |
| PR #366 / #577 / #4062 / #4684 | 165 / 141 / 154 / 840 items | 144 / 112 / 153 / 814 items |

Every item that the 4 differing packs lose is a `definition` item. Every lost cited path holds a `process.… =` assignment or `Object.defineProperty(process, …)`: 21/21, 27/27, 1/1 and 22/22 files. These are the `process` rows above. Caller, usage, enclosing and referenced-file items are unchanged. Wall time for the 32 PRs: 107 s on 6.0.3, 79 s on 7.0.2 (one run each).

### P0 lookup proof (`npm run proof:lookup`)

21/21 PASS on 7.0.2. Compared with the committed 6.0.3 report:

- G1-G6, G8, G10, G14-G17 and G19 have identical observed values, G17's two diagnostics (TS6385, TS6387) included.
- G7 has the same citation count (19).
- G9 and G11 differ only by commit hashes; G11 still has 5 then 6 references, all verified.
- G12: program build 37 ms (was 18), references 7 ms (was 14), RSS 69 MB (was 183). The `tsgo` child process's own memory is not included (**UNVERIFIED**).

### Tests

- `packages/warden`: `npm test` 606/606 and `npm run typecheck` clean on 7.0.2; `test/lookup.test.ts` 7/7.

## Dependencies

- `typescript` is 7.0.2 in both `packages/warden` and `proof/p0-runtime`; this supersedes Dependabot #211 and #209.
- `@sourcegraph/scip-typescript@0.6.2`, the proof's SCIP comparison candidate (G13/G14), depends on `typescript@^6.0.3`. npm now nests 6.0.3 under it in `proof/p0-runtime`. That copy is the candidate's own compiler, not Warden's lookup.

## Reproduce

```sh
# baseline: a checkout of main with `npm ci` in packages/warden (typescript 6.0.3); this branch with `npm ci` (7.0.2)
node proof/ts7-lookup/compare.ts --old <main>/packages/warden/src/lookup/service.ts --dir <repo dir> --out report.json \
  [--files a.cjs,b.ts] [--resolution bundler|node16|nodenext]
node proof/p7/lookup-check.ts --clone <gsd-core clone with the PR refs> --out p7.json   # run once per checkout, then compare
cd proof/p0-runtime && npm run proof:lookup
```

## Not verified

- `implementationsAt` beyond the interface and abstract member cases (see Gap 2).
- `packages/warden` was compared on `src/lookup` and `src/review` (16 files), not on all 213 TypeScript files: the 6.x side queries every identifier and was slow on the whole package.
- How `tsgo` treats tsconfig `plugins` (the override still sets `plugins: []`).
- The memory of the `tsgo` child process, and review latency on repositories larger than gsd-core.
- Whether upstream will add definition, implementation or options-based program requests; nothing in 7.0.2 says so.
