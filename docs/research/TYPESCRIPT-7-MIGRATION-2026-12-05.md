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
- in `packages/warden` (all 219 TypeScript files, `src`, `test` and `scripts`), 357 of 111143 definition queries and 501 of 62778 reference queries (2 definitions and 14 references are better, different or equal, see below);
- in gsd-core, 6 of 1709 reference queries.

They are classified **worse** below. None changes a P7 outcome. Of the `packages/warden` differences, only 28 definition queries and 0 reference queries are the kind that the review context pack issues (identifiers that are not declaration names; function names). Whether to accept them is an open owner question.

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
- **`implementationsAt`** (P0 proof G5) follows TypeScript 6 `getImplementationAtPosition` in `implementations` mode: find-references supplies the candidate locations, `relatedTo` keeps those reached by TypeScript 6's search set (the queried symbol, or a symbol that inherits it through class or interface bases, never a base), `addImplementationReferences` and `isImplementation` decide what counts (implementing declaration names, heritage clauses, object literals and function or class expressions at typed positions, ambient declarations other than interfaces and type aliases, `import`/`export … from` specifiers that rename), and the TypeScript 6 queue re-queries every entry. The first version of this method (find-references groups with a body) matched 165 of 315 fixture positions; the rebuild matches **514 of 514** (section "Verification of the open items", item 1). Nothing in Warden calls it outside the proof.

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
| `packages/warden` `src/lookup` + `src/review` (precise tier, first run) | 16 | 0 / 0 / 0 | 6735/6761 | 3586/3597 |
| `packages/warden` all TypeScript files: `src` 128, `test` 86, `scripts` 5 (precise tier; full corpus, 2026-12-05) | 219 | 0 / 0 / 0 | 110784/111143 | 62263/62778 |
|   of which `src` | 128 | 0 / 0 / 0 | 58345/58653 | 33312/33535 |
|   of which `test` | 86 | 0 / 0 / 0 | 51087/51138 | 28268/28560 |
|   of which `scripts` | 5 | 0 / 0 / 0 | 1352/1352 | 683/683 |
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
| An object-literal property whose contextual type comes from generic return inference (`const out: TestEntry[] = order.map((t) => ({ label, … }))`): TypeScript 6 gives the interface property (`TestEntry.label`), TypeScript 7 the literal's own property. The TypeScript 7 checker's contextual type there is the literal type (**measured** via `getContextualType`). | `packages/warden` full corpus: 122 definitions (109 return only the literal's own property; 13 return the literal's own property in place of the contract property, beside other equal sites) | **Worse** (the contract is one hop further away) |
| An object literal typed by a union or a mapped type (`Record<Union, V>`, a discriminated union, a `Record<Tier, number>`): TypeScript 6 gives the one matching member's property; TypeScript 7 gives every member's property (the 6.x answer included). All 235 extra sites carry the queried property's name. | `packages/warden` full corpus: 235 definitions (113 with 1 extra site, 53 with 2, 16 with 3, 12 with 6, 17 with 8, 24 with 11) | **Worse** (less precise, nothing lost) |
| An object literal passed to an overloaded call (`generateKeyPairSync('rsa', { modulusLength: 2048 })`): TypeScript 6 gave no definition for `modulusLength`; TypeScript 7 gives the property itself. | `packages/warden`: 2 definitions (`test/github-app.test.ts:22`, `test/publish-credential.test.ts:15`) | **Better** (a declaration where 6.x gave none) |
| A property declaration that TypeScript 6 listed among the references of an object-literal property queried at its own name; TypeScript 7 counts it as a declaration of the queried symbol, so `references()` leaves it out. TypeScript 7 still returns the site from `findReferences` with `isDefinition: true`; 6.x returned it with the flag unset. | `packages/warden` full corpus: 445 references (one site per query) | **Worse** for `references()` (one site per query no longer listed); nothing is missing from the TypeScript 7 `findReferences` answer |
| Two object literals, or an object literal and a `'key' in value` narrowing site, that TypeScript 6 linked through the same contextual type (`Record<Tier, number>`, an interface the literal is assigned to) and TypeScript 7 does not link. | `packages/warden` full corpus: 56 queries lose 144 sites (56 distinct) | **Worse** |
| TypeScript 7 links an object-literal property in `src/implement/slice.ts:269` to `src/approvals/criteria.ts:10-12`; TypeScript 6 linked it to `src/implement/citations.ts:25`. | `packages/warden`: 6 queries gain 12 sites (8 distinct) | **Different** (which interface is the contextual type was not decided) |
| The same reference listed twice by TypeScript 6 (43 against 42 entries, 52 against 50), once by TypeScript 7. | `packages/warden` tests: 8 queries | **Equal** (same set) |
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
- G12: program build 37 ms (was 18), references 7 ms (was 14), RSS 69 MB (was 183). The `tsgo` child process's own memory is not included here; it is measured below (section "Verification of the open items", item 4).

### Tests

- `packages/warden`: `npm test` 606/606 and `npm run typecheck` clean on 7.0.2; `test/lookup.test.ts` 7/7.

## Verification of the open items (2026-12-05, `main` at `0497ae4`)

Run on the merged lookup against the pre-migration `main` (`064258e`, `typescript@6.0.3`). Scripts and fixtures: `proof/ts7-lookup/implementations.ts`, `proof/ts7-lookup/memory.ts`, `proof/ts7-lookup/tsconfig-probe.mjs`, `proof/ts7-lookup/fixtures/`; the full-corpus run is `proof/ts7-lookup/compare.ts` with `--dir packages/warden`. Raw reports are not committed (they hold only paths and positions; regenerate with the commands under "Reproduce").

### 1. `implementationsAt` against `getImplementationAtPosition` (first version FAILED; rebuilt, 514 of 514 equal)

Fixtures in `fixtures/implementations/` (9 files): interface methods and properties implemented by classes, getters, function-typed properties, object literals (typed variables, call arguments, return types, `satisfies`, `as`, arrays, parenthesized); generic interfaces and classes; overridden methods in a four-deep class chain and an anonymous class expression; abstract classes with abstract methods, properties and accessors, and an abstract intermediate class; static members, parameter properties, accessor pairs, `super` calls, mapped types, namespaces, enums; type-only declarations (type aliases of object and function types, a union, `declare` function, class and const, overloads); named re-exports, `export *`, `export * as`, import aliases, direct imports and namespace imports; merged interfaces, a construct signature, an index signature, lib symbols (`String`, `length`, `Symbol`, `dispose`, `Disposable`). A position is equal when the set of result positions (file, line, column) is equal; lib sites are named by file name, because each compiler ships its own copy of the lib files.

First version (find-references groups with a body or initializer), measured on the first 7 files (315 positions): 165 equal, 150 different.

| Difference of the first version | Positions | Call |
|---|---|---|
| TypeScript 6 returns the implementers; the first version returned nothing for an interface, type alias, enum, overloaded function or type-only member | 61 | **Worse** |
| Strict subset: object-literal implementers missing; a queried class returned only itself | 50 | **Worse** |
| Strict superset: a member queried at an implementation returned the base and sibling overrides | 32 | **Worse** |
| TypeScript 6 returns ambient lib declarations the first version filtered out | 5 | **Different** |
| `class Lazy { name!: string }`: TypeScript 6 returns nothing, the first version returned siblings | 2 | **Different** |

Causes found while rebuilding: TypeScript 7 find-references groups are not TypeScript 6's `implementations` search (they include bases and siblings, and they omit object literals typed by `satisfies` or `as`, a mapped-type property, and the queried node itself in that case); `NodeFlags.Ambient` is `1 << 23` in TypeScript 7 (`1 << 25` in TypeScript 6, where `1 << 25` is `JsonFile` in TypeScript 7), so the first version's ambient filter never applied; TypeScript 7 returns a different symbol object for a property reached through an instance type than for its declaration, so symbols are compared by declaration as well as by id.

Rebuilt (`packages/warden/src/lookup/ts7.ts`, `Ls.implementationsAt`): `node proof/ts7-lookup/implementations.ts` gives **514 equal of 514 (380 non-empty, 134 empty on both sides), 0 worse, 0 better, 0 different**. Unit test: `packages/warden/test/lookup-implementations.test.ts` (6 tests with the TypeScript 6 answers as expectations). JavaScript files and a project of several tsconfig files were not part of the fixture set (**unverified**). Warden itself (`packages/warden/src`) has no caller; P0 proof G5 passes (`npm run proof:lookup`, 21/21).

### 2. Full-corpus comparison of `packages/warden` (all 219 TypeScript files)

`node proof/ts7-lookup/compare.ts --old <pre-migration main>/packages/warden/src/lookup/service.ts --dir packages/warden --out report.json`. The earlier run covered 16 files. Totals:

| | Files | Tier / AST / function-like differences | Definitions equal | References equal |
|---|---|---|---|---|
| All | 219 | 0 / 0 / 0 | 110784 of 111143 (99.68%) | 62263 of 62778 (99.18%) |

Each of the 359 definition differences and 515 reference differences is classified in the "Each difference, classified" table above (the `packages/warden` rows). Counts by class:

| Class | Definition queries | Reference queries |
|---|---|---|
| Worse | 357 (235 union or mapped type, nothing lost; 122 own property instead of the contract) | 501 (445 interface-property site now an `isDefinition` and left out of `references()`; 56 lose 144 sites) |
| Better | 2 | 0 |
| Different (contextual-type choice) | 0 | 6 |
| Equal (same set) | 0 | 8 |
| Total | 359 | 515 |

By construct, all 359 definition differences are on an object-literal property name (331), a shorthand property (26) or the property of a property access (2). The review context pack skips declaration names (`packages/warden/src/review/context.ts:79`, `isDeclName` includes property assignments), so 331 of them are never asked in production; **28** definition queries remain that the pack can issue (26 shorthand properties and 2 property accesses, in `src/merge/gates.ts`, `src/tasks/registry.ts`, `src/runner/opencode.ts`, `src/review/*`, `src/replay/*`, `src/verify/*` and 3 test files). Of the corpus's 82325 identifiers that are not declaration names, those 28 differ. The pack calls `references()` only for the name of a touched function (`context.ts:102`); of the corpus's 781 function-name positions, **0** differ. The pack outcome itself (defect region present, later-fix files cited) was not re-run on `packages/warden` pull requests (see "Not verified").

Wall time of the queries over the 219 files (one run, both sides in one process): 6.0.3 436.6 s, 7.0.2 382.2 s; building the 7.0.2 lookup 323 ms.

### 3. tsconfig `plugins`, `references`, `composite` (VERIFIED: none of them errors)

`node proof/ts7-lookup/tsconfig-probe.mjs` (fixtures in `fixtures/tsconfig-probe/`), 7.0.2:

| tsconfig feature | API behaviour (measured) |
|---|---|
| `plugins: [{ "name": "nonexistent-plugin-xyz" }]` | Ignored, no diagnostic. The project's `compilerOptions` has no `plugins` property (neither with the entry nor with the override's `plugins: []`; `dist/api/*.d.ts` has no `plugins` field either); the program and its diagnostics are identical (TS2322 on the fixture's deliberate error, nothing else). |
| `composite: true`, `include` lists `a.ts` only, `a.ts` imports `b.ts` | Works. `b.ts` is in the program; `composite` and `declaration` are reported in the options; the semantic diagnostics of `a.ts` hold TS6307 ("not listed within the file list of project"), as `tsc` gives. Through Warden's override (`composite: false`, `noEmit`), the program is the same and TS6307 is gone. |
| `references: [{ path: "../lib" }]` to a composite project | Works without error, and the reference is **not used for resolution**: with a hand-written `lib/dist/lib.d.ts` of a different signature, the program of `app` holds `lib/src/lib.ts` (not the `.d.ts`), no TS2345, no TS6305 ("output file has not been built"). The program is identical when the same tsconfig goes through Warden's override (no `references`). The referenced project opened directly works. |

So the override's `plugins: []` and `composite: false` are inert on 7.0.2 (harmless), and `references` loses nothing for Warden because the import resolves to the source file either way. Not measured: a build mode (`tsc -b`), `disableSourceOfProjectReferenceRedirect`, a plugin package that exists.

### 4. Memory of the `tsgo` child (measurement only)

`node proof/ts7-lookup/memory.ts --dir packages/warden`, macOS arm64, RSS from `ps` in KB; the child is the `lib/tsc --api` process of the per-platform package.

| Phase | `tsgo` child RSS | node process RSS |
|---|---|---|
| Before the lookup is built | no child | 89,104 KB |
| `new CodeLookup(...)` returned (child spawned, `packages/warden` project opened, 219 files) | 162,848 KB (159 MB) | 127,792 KB |
| First `sourceFile()` | 162,912 KB | 129,296 KB |
| After 111,143 `definitions()` and 62,778 `references()` over all 219 files | 527,072 KB (515 MB); highest sample between queries 527,072 KB | 306,256 KB |
| After `dispose()` | child exited | 307,680 KB |

The child grows about 364 MB during the full-corpus run; the project is already loaded after construction (the constructor builds the precise program). A second reading, sampling the child every 2 s during the 6.0.3-versus-7.0.2 full-corpus compare: 413 MB at 14 s, 434 MB at 63 s, 464 MB at 152 s (one run). No limit was added. Larger repositories: unknown.

### 5. Upstream request surface (checked against primary sources)

| Source | Definition / implementation / options-based program |
|---|---|
| `microsoft/typescript-go` at the tag `typescript/v7.0.2` (commit `2bd066d87f5bafd315be9f40889d0a60b9e58e0b`, 2026-07-08, equal to the npm `gitHead`): `internal/api/proto.go` method list | No definition or implementation method. `UpdateSnapshotParams` holds `openProjects`, `closeProjects`, `fileChanges`, `openFiles`, `closeFiles` and no compiler options (`proto.go:308-327`). |
| `microsoft/typescript-go` `main` (archived; README "This Repo Is Closed", development moved to `microsoft/TypeScript`; last push 2026-08-31), `internal/api/proto.go` | Still no definition or implementation method. Added after 7.0.2: `Emit`, `GetConfigFileNames`, `GetSymbolsInScope`, `ParseCommandLine`, `ReadConfigFile`, `Transpile*`, `UpdateTemporarySnapshot` and others. Pull request 4893 "Move language service methods into dedicated namespace" was merged 2026-08-13; issue 4503 "Add APIs that set the compiler options programatically" is closed; `createProgram` (pull request 4914, 2026-08-19) was closed unmerged with the move back to `microsoft/TypeScript`. |
| npm `typescript@7.1.1-rc` (published 2026-12-04, `gitHead` `75280642094620aaa7fa01077be1f456d0178655`), `dist/api/sync/api.d.ts` | **Options-based program: yes.** `API.createProgram(rootFiles, compilerOptions, createProgramOptions?)` (`api.d.ts:265-267`). `LanguageService` has `getImportAdderEdits`, `getImportEditsForSymbols`, `getReferencedSymbolsForNode`, `getSignatureUsage`, `getCompletionsAtPosition`, `formatNodeForInsertion`: **no definition, no implementation**. |
| npm `typescript@7.2.0-dev.20261205.1` (`next`, `gitHead` `7141cc0b494f07bdb0171029644c51ac451e267f`) | The same: `createProgram` and `reconfigureProgram` present; no definition or implementation. |
| npm dist-tags on 2026-12-05 | `latest` 7.0.2, `rc` 7.1.1-rc, `beta` 7.1.0-beta, `next` 7.2.0-dev.20261205.1. The Warden pin (7.0.2) has none of the three; the options-based program is in 7.1 once it is promoted. |
| Issue searches in `microsoft/typescript-go` and `microsoft/TypeScript` (go to definition, implementation, language service API) | No issue or pull request asking for definition or implementation requests in the API was found; `microsoft/TypeScript#63800` (API usage patterns for editor extensions, closed) discusses what the API exposes. An absent issue is not a statement of plans: **unknown** whether definition or implementation is planned. |

Consequence: on 7.1 the synthesized-tsconfig-through-callbacks workaround (Gap 1) could be replaced by `createProgram`; definitions and implementations still need `ts7.ts`.

## Verification of the two named gaps (2026-12-05): JavaScript and multi-tsconfig projects

Same method as above: TS 6.0.3 against TS 7.0.2 on the same files, position by position. Fixtures under `proof/ts7-lookup/fixtures/`: `implementations-js` (allowJs and checkJs, `.js` `.cjs` `.mjs`, JSDoc `@implements` `@extends` `@type` `@satisfies` `@typedef import()`, `module.exports = {...}` and `= class|function|arrow`, `exports.x =`, destructured `require`, a `function Old` with `Old.make =` and `Old.prototype.m =`, namespace import of a CommonJS file), `cjs-idioms` (`Object.defineProperty(exports, ...)`, `exports.__esModule`, `module.exports = { a, b, c: function () {} }`, `exports = module.exports = fn`, a UMD wrapper, `require` of JSON, `require(variable)`, default, named and namespace ES imports of CommonJS files, a class extending an exported class), `js-cjs-repo` (no tsconfig: the inferred tier), `multi`. `implementations.ts` takes `--tsconfig` and compares sets without duplicates (TS 6 returns some sites twice).

### `implementationsAt`: every position equal or better

| Fixture | Positions | Equal | Difference |
|---|---|---|---|
| `implementations` (TypeScript) | 514 | 514 | none |
| `implementations-js` | 176 | 175 | 1, better: `ns.Circle` through `import * as ns` of a CommonJS file (TS 6 nothing, TS 7 the class and its subclasses, as for the named import) |
| `cjs-idioms` | 168 | 166 | 2, both better: `class Impl extends dp.Svc` (TS 7 also lists the subclass, TS 6 lists it only through the destructured binding), and `import objDefault, { a as aa }` (TS 7 also lists the `a` specifier name, as it does for TypeScript) |

Found worse, fixed (each by re-running the comparison): a destructured `require` binding missed subclasses (the shorthand's class is searched too); the `Name.member = ...` assignments of a function constructor (TS 6 lists them with the shorthand `{ Old }`, not otherwise: checked on eight variants); `module.exports = class|function|arrow`; JSDoc `import('...').Name` references; `module`, `exports`, `exports.x` and `Object.defineProperty(exports, ...)` queries (TS 6: the `module.exports =` assignments of the file plus the `require` and `import` specifiers naming it; none for an object literal of shorthand properties only, which TS 6 does not treat as an export of its own: checked on five variants); a destructured binding listed through the shorthand of `module.exports = { a }`; a string-literal site is spanned inside its quotes.

TS 6 returned one answer TS 7 deliberately does not: for the parameter `factory` of a UMD wrapper, TS 6 lists `const lib = require('./umd')`, but `lib` holds the result of `factory()`. TS 7 find-references groups `lib` with `factory` as well, and the alias rule that lists it was added, so the answer is equal (166 of 168 above).

### Definitions and references (`compare.ts`, both versions through `CodeLookup`)

| Fixture | Definitions equal | References equal | Tier differences | Walk differences |
|---|---|---|---|---|
| `implementations-js` (9 files) | 151 of 189 | 80 of 133 | 0 | TS 7 also visits identifiers inside JSDoc (16, 4 and 2 more in three files; none only in TS 6) |
| `cjs-idioms` (6 files) | 111 of 168 | 60 of 113 | 0 | 0 |
| `js-cjs-repo` (inferred tier, 4 files) | 107 of 107 | 63 of 68 | 0 | 0 |

No position has a TS 6 answer that TS 7 lacks: definitions where TS 7 is empty and TS 6 is not, 0 in all three fixtures; references TS 6 lists and TS 7 does not, 0 in all three. What differs, all with TS 7 giving more or going further:

- Definitions, TS 6 answered nothing and TS 7 the declaration: 12 (`implementations-js`), 22 (`cjs-idioms`).
- Definitions, TS 6 answered the queried position itself (a `require` or `import` binding, an object-literal member typed by JSDoc `@type`, `@satisfies`, `@implements`): 20 and 23; TS 7 answers the declaration in the other file or the interface member. Another 6 and 12 where TS 6 stopped at the binding of the import and TS 7 follows it to the class, the file's `module.exports` target, the JSON file or the function.
- References, TS 6 answered nothing: 35 and 24; TS 6 lists a subset of TS 7's: 18, 29 and 4 (`js-cjs-repo`), the extra sites being uses in importing files and JSON properties.
- `exports.run = function run` (`js-cjs-repo`, `lib/util.js:2:9`) was the one reference TS 6 listed (the destructured `run` in `test/core.test.cjs`) and TS 7 did not: fixed, `referencesAt` on an `exports.x =` declaration now also lists the destructured `require` bindings and the property accesses on a `require` variable.
- Also fixed (worse before): the declaration name of `this.p =` and `F.prototype.p =`; the shorthand `{ Old }` of a function with `Old.make =`; `module.exports = name` (TS 6: the aliased declaration), `= class X {}` (the class name), `exports.x = name` and `= class X {}` likewise; `Object.defineProperty(exports, 'x', ...)` also declares `x`; `module.exports` reference spans.
- Seen in the TypeScript fixture `implementations`: `typeonly.ts:7:23` (`kind` in an object literal typed by a discriminated union): TS 7 returns both union members, TS 6 only the matching one (superset, 1 of 514).

### Multi-tsconfig (`fixtures/multi`)

Layout: `tsconfig.base.json`; `tsconfig.json` (root: `src`, `shared`); `tsconfig.test.json` (`src`, `orphan`, `shared`); `packages/a/tsconfig.json` (composite, `references` `../b`, includes `../../shared`); `packages/b/tsconfig.json` (composite); `shared/contract.ts` belongs to the root, the test config and package a (three tsconfigs); `orphan/y.ts` only to `tsconfig.test.json`; `src/main.ts` to the root and the test config.

| Check | Result |
|---|---|
| `implementationsAt`, TS 6 against TS 7, one run per tsconfig (root, test, `packages/a`, `packages/b`) | 50 of 50, 64 of 64, 52 of 52, 44 of 44 equal (0 differences). A file in two tsconfigs gives the same answer in each project. |
| `CodeLookup` definitions and references over the repository (`compare.ts`) | definitions 50 of 50, references 33 of 33, tier differences 0. |
| Tier of each file (identical in both versions) | `src/main.ts` and `shared/contract.ts` precise (root tsconfig); **`orphan/y.ts`, `packages/a/src/a.ts` and `packages/b/src/b.ts` text**: Warden reads only the root `tsconfig.json`, so a file covered only by another tsconfig, a nested one or none is on the text tier, in 6.0.3 and in 7.0.2 alike. `references` are not followed. |

Full `packages/warden` corpus re-run after all these changes (222 files: the 219 plus the three new test files): tier, AST and function-like differences 0 / 0 / 0; definitions 113432 of 113790 equal (358 differences, one fewer than the 359 before) and references 63538 of 64053 equal (515 differences, the same 515). The new files add only equal queries.

## Dependencies

- `typescript` is 7.0.2 in both `packages/warden` and `proof/p0-runtime`; this supersedes Dependabot #211 and #209.
- `@sourcegraph/scip-typescript@0.6.2`, the proof's SCIP comparison candidate (G13/G14), depends on `typescript@^6.0.3`. npm now nests 6.0.3 under it in `proof/p0-runtime`. That copy is the candidate's own compiler, not Warden's lookup.

## Reproduce

```sh
# baseline: a checkout of main with `npm ci` in packages/warden (typescript 6.0.3); this branch with `npm ci` (7.0.2)
node proof/ts7-lookup/compare.ts --old <main>/packages/warden/src/lookup/service.ts --dir <repo dir> --out report.json \
  [--files a.cjs,b.ts] [--resolution bundler|node16|nodenext]
node proof/ts7-lookup/implementations.ts --old <pre-migration main>/packages/warden --dir proof/ts7-lookup/fixtures/implementations --out impl.json
#   JavaScript and CommonJS idioms: --dir proof/ts7-lookup/fixtures/implementations-js or cjs-idioms; one tsconfig of several: --dir proof/ts7-lookup/fixtures/multi --tsconfig packages/a/tsconfig.json
node proof/ts7-lookup/memory.ts --dir packages/warden --out memory.json
node proof/ts7-lookup/tsconfig-probe.mjs
node proof/p7/lookup-check.ts --clone <gsd-core clone with the PR refs> --out p7.json   # run once per checkout, then compare
cd proof/p0-runtime && npm run proof:lookup
```

## Not verified

- Review latency on repositories larger than gsd-core.
- Whether upstream will add definition or implementation requests to the API: not in 7.0.2, 7.1.1-rc or 7.2.0-dev.20261205.1 (below); no plan was found in the issue tracker.
- The memory of the `tsgo` child on repositories larger than `packages/warden` (measured below on `packages/warden` only).
- The review-pack outcome (defect region present, later-fix files cited) on TypeScript pull requests: it was measured on gsd-core (JavaScript) only. For `packages/warden` only the lookup answers were compared.
- Reading per-package tsconfig files: open owner decision (Warden reads the root `tsconfig.json` only; see the question in the pull request). Not measured: the memory and time of one `tsgo` project per package.
