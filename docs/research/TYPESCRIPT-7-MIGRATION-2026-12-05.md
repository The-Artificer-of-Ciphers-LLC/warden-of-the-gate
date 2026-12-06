# Moving the lookup code to TypeScript 7: what the 7.0.2 API can and cannot express

**Domain:** Migrating `packages/warden` (lookup tier, review context pack) and `proof/p0-runtime` (P0 lookup proof) from `typescript@6.0.3` to `typescript@7.0.2`, as the owner decided. Dependabot PRs #211 (`packages/warden`) and #209 (`proof/p0-runtime`) bump the pin and break, because both packages import the TypeScript 6 JavaScript compiler API.
**Researched:** 2026-12-05, against `main` at `4a7c0d2`. Primary sources only: the published `typescript@7.0.2` tarball and its `@typescript/typescript-darwin-arm64@7.0.2` binary from the npm registry, the `microsoft/typescript-go` source at tag `typescript/v7.0.2` (commit `2bd066d87f5bafd315be9f40889d0a60b9e58e0b`, the same commit as the tarball's `gitHead`), and the npm registry metadata. Behaviour claims marked **measured** come from running 7.0.2 and 6.0.3 side by side on a small fixture (method under "Reproduce").
**Confidence:** HIGH for what the package exports and what was measured. Anything not checked is marked **UNVERIFIED**.

> **Status: research. The migration is blocked on owner decisions.** The TypeScript 7 API cannot express three things the lookup code does today (see "Gaps"). Following the rule "never invent a workaround that changes behaviour silently", no source file and no `typescript` pin is changed by this note.

## Verdict

TypeScript 7 does not ship the TypeScript 6 compiler API. The `typescript@7.0.2` root export holds only the version string. Its programmatic API is a different, IPC-based client under `typescript/unstable/*`: it spawns the native `tsgo` binary and talks to it over a pipe. That client can open a project **from a tsconfig file**, route every file read through JavaScript callbacks (so the snapshot sandbox still works), parse the AST, resolve symbols and find all references across a project. It **cannot**:

1. create a program from compiler options and a root-file list with no tsconfig (the `inferred` tier, and the proof's `createProgram` checks);
2. run go-to-definition or go-to-implementation (the API has no `getDefinitionAtPosition` or `getImplementationAtPosition`; the nearest calls give different answers, **measured**);
3. use `moduleResolution: node10`, which 7.0 removes (error TS5108, **measured**); the `inferred` tier pins exactly that.

It also drops `ts.isFunctionLike`, which `review/context.ts` uses in four places; the nearest export, `isFunctionLikeDeclaration`, matches fewer node kinds.

Microsoft publishes `@typescript/typescript6` to keep the 6.x API importable next to 7. It is a re-export of `typescript@^6`, so it keeps today's behaviour exactly, but the compiler underneath is still TypeScript 6.

## What 7.0.2 exports

| Fact | Source |
|---|---|
| `"exports"` maps `.` to `./lib/version.cjs`. Other entry points: `./unstable/sync`, `./unstable/async`, `./unstable/fs`, `./unstable/proto`, `./unstable/ast` and subpaths (`is`, `factory`, `utils`, `scanner`, `visitor`, `clone`). | `typescript@7.0.2/package.json` (`npm pack typescript@7.0.2`) |
| `lib/version.d.cts` declares only `version` and `versionMajorMinor = "7.0"`. `import ts from 'typescript'` therefore has no `createLanguageService`, `readConfigFile`, `parseJsonConfigFileContent`, `sys`, `ScriptSnapshot`, `createProgram`, `getPreEmitDiagnostics` or `flattenDiagnosticMessageText`. | `typescript@7.0.2/lib/version.d.cts` |
| The compiler is a native binary from a per-platform optional dependency (`@typescript/typescript-darwin-arm64` and 19 others). Lib `.d.ts` files ship inside that package's `lib/`. | `package.json` `optionalDependencies`; **measured**: the read callback received `node_modules/@typescript/typescript-darwin-arm64/lib/lib.es2022.full.d.ts` |
| `API` (sync) offers `parseConfigFile(file)` and `updateSnapshot({ openProjects, openFiles, ... })`. A `Snapshot` yields `Project`s, each with `program`, `checker` and `emitter`. | `dist/api/sync/api.d.ts:23-39`, `dist/api/proto.d.ts:61,77` |
| `openProjects` takes tsconfig paths. `openFiles` loads a file into its tsconfig's project or into "the inferred project". `UpdateSnapshotParams` has no field for compiler options or a root-file list. | `dist/api/proto.d.ts:48-95` |
| `APIOptions.fs` hooks `readFile` (string = content, `null` = missing with no fallback, `undefined` = real file system), `fileExists`, `directoryExists`, `getAccessibleEntries` and `realpath`. | `dist/api/fs.d.ts:5-21`, `dist/api/options.d.ts` |
| `Checker` offers `getSymbolAtPosition`, `getAliasedSymbol`, `getReferencesToSymbolInFile` (one file) and `getReferencedSymbolsForNode` (a definition plus its reference nodes per entry). It has nothing for go-to-definition or go-to-implementation. | `dist/api/sync/api.d.ts:207-298`; the server's method list, `internal/api/proto.go:57-200` at the tag |
| `getReferencedSymbolsForNode` runs the language service's find-references over every source file in the program. | `internal/api/session.go:3249-3273` at the tag (`langSvc.GetReferencedSymbolsForNode(ctx, params.Position, node, program.GetSourceFiles())`) |
| `Program` has `getSourceFile`, `getSourceFileNames`, and syntactic, semantic, suggestion and program diagnostics per project. | `dist/api/sync/api.d.ts:131-206` |
| AST nodes have `parent`, `forEachChild`, `getStart(sf)`, and `SourceFile.getLineAndCharacterOfPosition` / `getPositionOfLineAndCharacter`. `unstable/ast` exports `isIdentifier`, `isCallExpression`, `isVariableStatement`, `isFunctionLikeDeclaration` and the other node guards, but **not** `isFunctionLike` or a free `forEachChild`. | `dist/ast/ast.d.ts:38-84`; **measured** with `import('typescript/unstable/ast')` |
| `ScriptTarget`, `ModuleKind` and `ModuleResolutionKind` exist only as internal `#enums/*` imports; `ModuleKind` is re-exported from `unstable/sync`. | `dist/ast/index.d.ts:9`, `dist/api/sync/api.d.ts:21` |

## 6.x compatibility package

`@typescript/typescript6@6.0.2` (published 2026-07-06 by `typescript-deploys`, repository `microsoft/TypeScript`) has 9 files. Its `lib/typescript.js` is `module.exports = require("@typescript/old")`, and its only dependency is `"@typescript/old": "npm:typescript@^6"`. That range resolves to the current pin, 6.0.3. Its README says it "reexports the TypeScript 6 API" next to a `tsc6` command. Source: `npm view @typescript/typescript6 --json` and the packed tarball. **UNVERIFIED:** how long Microsoft will maintain it; neither the package nor its README says.

## What Warden uses, and whether 7.0.2 can express it

| Use today | Where | 7.0.2 equivalent | Same results? |
|---|---|---|---|
| `ts.version` | `packages/warden/src/lookup/service.ts:14`, `proof/p0-runtime/src/lib/lookup.ts:105`, `proof/p0-runtime/src/proofs/lookup.ts:54` | `version` from `typescript` | yes |
| Parse the repository tsconfig through a sandboxed host | `service.ts:40-42,147-150`; proof `lib/lookup.ts:47-48` | `API.parseConfigFile`, or `openProjects` with `fs` callbacks that return `null` outside the snapshot | Expressible. The sandbox moves from a host object to the `fs` callbacks. |
| Override options on the precise tier (`plugins: undefined`, `noEmit`, `composite: false`, `incremental: false`, `skipLibCheck`) | `service.ts:44` | none: a project takes its options only from its tsconfig | **Gap 1.** **UNVERIFIED** whether `tsgo` loads tsconfig `plugins` at all; if it does not, the override has nothing to do. |
| A Warden-built `allowJs` program over JS outside the tsconfig, with fixed options and an explicit file list (the `inferred` tier) | `service.ts:49-53` | none without a tsconfig file on disk or a synthesized one served through `fs.readFile` | **Gaps 1 and 3** |
| `getDefinitionAtPosition` | `service.ts:87`, proof `lib/lookup.ts:116` | `getSymbolAtPosition` then `declarations` / `getAliasedSymbol` | **Gap 2: no, measured** (below) |
| `findReferences` with `isDefinition` | `service.ts:95-96`, proof `lib/lookup.ts:126-128` | `getReferencedSymbolsForNode`. The definition node comes back inside `references` with no `isDefinition` flag (**measured**), so it has to be filtered out by comparing against `entry.definition`. | Probably. **UNVERIFIED** against the existing tests, because the run stops before porting. |
| `getImplementationAtPosition` | proof `lib/lookup.ts:121`, check G5 | none | **Gap 2** |
| `createProgram(files, options)` + `getPreEmitDiagnostics` + `flattenDiagnosticMessageText` (lib-floor and Node-floor checks) | proof `proofs/lookup.ts:172-173,188` | none without a tsconfig | **Gap 1** |
| A language service from options for `getSuggestionDiagnostics` (deprecated API, TS6385) | proof `proofs/lookup.ts:200-201` | `Program.getSuggestionDiagnostics`, but only on a tsconfig project | **Gap 1** |
| `ts.createSourceFile` to turn an offset into a line | proof `lib/lookup.ts:101` | `program.getSourceFile(f).getLineAndCharacterOfPosition` (the cited file is always in the program) | yes |
| AST walk: `ts.forEachChild`, `ts.is*` guards, `getStart`, line/position helpers | `packages/warden/src/review/context.ts:74-226`, proof `lib/lookup.ts:87-90` | `node.forEachChild`, `unstable/ast` guards | Yes, except `ts.isFunctionLike` (`context.ts:174,182,209,220`): there is no export of that name, and `isFunctionLikeDeclaration` leaves out signature kinds. |
| `tsc -p tsconfig.json --noEmit` (typecheck script) | `packages/warden/package.json:42` | the 7.0.2 `tsc` | **Measured:** exits with 0 errors on `packages/warden` (with the 6.0.3 types still installed for the `typescript` import). |

## Gaps (questions for the owner)

1. **No program from options.** 7.0.2 builds a project only from a tsconfig file. The `inferred` tier and the proof's `createProgram` / language-service checks pass options directly. The only route through the API is to synthesize a tsconfig and serve it from the `fs.readFile` callback at a path that does not exist on disk. **Measured:** this works mechanically (`openProjects` on the virtual path loaded both JS files as roots). It is still a workaround the API does not document, and the open question is whether Warden should depend on it.
2. **No go-to-definition or go-to-implementation.** **Measured** on the fixture:
   - From `helper(2)` in `js/main.js` (bound by `const { helper } = require('./util')`), 6.0.3 `getDefinitionAtPosition` returns the function name in `util.js` (offset 9). In 7.0.2, `getSymbolAtPosition` returns the local binding; `getAliasedSymbol` then returns the `module.exports = { helper }` shorthand property (node kind 304), not the function.
   - For TS-to-TS imports (`useIt`, `new Mem()`), 6.0.3 returns the declaration's **name** span (`a.ts@135`, `@64`). 7.0.2 symbol declarations start at the declaration node (`a.ts@119`, `@51`). Mapping to the name node is possible, but copying 6.0.3's go-to-definition rules (aliases, constructors, CommonJS) would mean re-implementing language-service logic in Warden.
   - The proof's G5 check needs implementations of an interface member; 7.0.2 has no call for that.
3. **`moduleResolution: node10` was removed.** The `inferred` tier pins `module: CommonJS, moduleResolution: Node10` (`service.ts:51`). In 7.0.2 that raises program diagnostic TS5108 ("Option 'moduleResolution=node10' has been removed"). **Measured.** Any replacement (`bundler`, `node16`, `nodenext`) resolves `require()` paths differently, and the `inferred` tier's answers would change with it.

The choices this leaves the owner:

- (a) Use `@typescript/typescript6` for the lookup API and `typescript@7.0.2` for `tsc`. Behaviour stays the same, but the lookup still runs the TypeScript 6 compiler.
- (b) Accept the behaviour changes: a virtual tsconfig, a new `moduleResolution` for the `inferred` tier, a definition and implementation lookup rebuilt from symbols, and `isFunctionLike` rebuilt from node kinds. Then re-baseline the lookup tests and the P0 proof against 7.0.2.
- (c) Keep 6.0.3 for the lookup until the TypeScript 7 API grows definition and implementation calls and a way to build a program from options. **UNVERIFIED:** whether upstream plans either; nothing in the 7.0.2 package says so.

## Reproduce

```sh
mkdir t && cd t && npm init -y && npm i --ignore-scripts typescript@7.0.2 ts6@npm:typescript@6.0.3
# fixture: tsconfig (NodeNext) over src/a.ts (interface Store, class Mem, useIt) and src/b.ts (imports them);
# js/util.js (function helper, module.exports = { helper }) and js/main.js (const { helper } = require('./util'))
# then: new API({ cwd, fs: { readFile } }) from 'typescript/unstable/sync'; updateSnapshot({ openProjects: [tsconfig] });
# checker.getSymbolAtPosition / getAliasedSymbol / getReferencedSymbolsForNode, versus ts6 createLanguageService
# getDefinitionAtPosition / findReferences over the same files.
```

## Not verified

- Whether the ported find-references reproduces `packages/warden/test/lookup.test.ts` and the P0 proof's G1/G6 results exactly (the run stopped before porting).
- How `tsgo` handles tsconfig `plugins`, project `references` and `composite` when the API opens a project.
- Whether the native API process's start-up cost and memory change Warden's review latency.
- How long `@typescript/typescript6` will be maintained, and whether upstream plans definition, implementation or options-based program calls.
