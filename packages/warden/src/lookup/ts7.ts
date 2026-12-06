import { SymbolFlags } from 'typescript/unstable/sync';
import type { NodeHandle, Project, Symbol as TsSymbol } from 'typescript/unstable/sync';
import { NodeFlags, SyntaxKind, getTouchingPropertyName } from 'typescript/unstable/ast';
import type { Node, SourceFile } from 'typescript/unstable/ast';

/** Language-service queries rebuilt on the TypeScript 7 API (`typescript/unstable/sync`), which exposes the checker and find-all-references but no
 *  go-to-definition or go-to-implementation (research: docs/research/TYPESCRIPT-7-MIGRATION-2026-12-05.md). `definitionsAt` follows the TypeScript 6
 *  language service's `getDefinitionAtPosition` (services/goToDefinition.ts) branch by branch for identifiers; `referencesAt` maps
 *  `getReferencedSymbolsForNode` back to TypeScript 6's `findReferences` shape, `isDefinition` included. Results are positions: the start of the declaration
 *  name (or of the declaration when it has none), in UTF-16 code units like TypeScript 6. */
export interface At { fileName: string; start: number; end: number }
// Any node shape: the TS 7 AST types are a union per kind; this module reads fields by name like the TS 6 services did.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** TypeScript 6 `isFunctionLike`: the same SyntaxKind set by name. `JSDocFunctionType` has no TS 7 kind (the parser no longer produces it). */
const FUNCTION_LIKE = new Set<number>(['MethodSignature', 'CallSignature', 'JSDocSignature', 'ConstructSignature', 'IndexSignature', 'FunctionType', 'JSDocFunctionType', 'ConstructorType',
  'FunctionDeclaration', 'MethodDeclaration', 'Constructor', 'GetAccessor', 'SetAccessor', 'FunctionExpression', 'ArrowFunction']
  .map((k) => (SyntaxKind as unknown as Record<string, number | undefined>)[k]).filter((k): k is number => typeof k === 'number'));
export const isFunctionLike = (n: N): boolean => !!n && FUNCTION_LIKE.has(n.kind);

/** TypeScript 6 `isDeclarationKind`, by name. */
const DECLARATION = new Set<number>(['ArrowFunction', 'BindingElement', 'ClassDeclaration', 'ClassExpression', 'ClassStaticBlockDeclaration', 'Constructor', 'EnumDeclaration', 'EnumMember',
  'ExportSpecifier', 'FunctionDeclaration', 'FunctionExpression', 'GetAccessor', 'ImportClause', 'ImportEqualsDeclaration', 'ImportSpecifier', 'InterfaceDeclaration', 'JsxAttribute',
  'MethodDeclaration', 'MethodSignature', 'ModuleDeclaration', 'NamespaceExportDeclaration', 'NamespaceImport', 'NamespaceExport', 'Parameter', 'PropertyAssignment', 'PropertyDeclaration',
  'PropertySignature', 'SetAccessor', 'ShorthandPropertyAssignment', 'TypeAliasDeclaration', 'TypeParameter', 'VariableDeclaration', 'JSDocTypedefTag', 'JSDocCallbackTag', 'JSDocPropertyTag',
  'NamedTupleMember'].map((k) => (SyntaxKind as unknown as Record<string, number | undefined>)[k]).filter((k): k is number => typeof k === 'number'));
const K = SyntaxKind;
const isId = (n: N): boolean => n?.kind === K.Identifier;
const isPA = (n: N): boolean => n?.kind === K.PropertyAccessExpression;
const isEA = (n: N): boolean => n?.kind === K.ElementAccessExpression;
const isBin = (n: N): boolean => n?.kind === K.BinaryExpression;
const isStrLike = (n: N): boolean => n?.kind === K.StringLiteral || n?.kind === K.NoSubstitutionTemplateLiteral;
const isClassLike = (n: Node | undefined) => n?.kind === K.ClassDeclaration || n?.kind === K.ClassExpression;

function isRightSideOfPropertyAccess(n: Node): boolean { const p = n.parent as N | undefined; return isPA(p) && p.name === n; }
const climbPastPropertyAccess = (n: Node): Node => (isRightSideOfPropertyAccess(n) ? n.parent : n);
function invokedExpression(n: N): Node | undefined {
  switch (n.kind) {
    case K.TaggedTemplateExpression: return n.tag;
    case K.JsxOpeningElement: case K.JsxSelfClosingElement: return n.tagName;
    case K.BinaryExpression: return n.right;
    case K.JsxOpeningFragment: return n;
    default: return n.expression;
  }
}
function isCallLike(n: N | undefined): boolean {
  if (!n) return false;
  switch (n.kind) {
    case K.CallExpression: case K.NewExpression: case K.TaggedTemplateExpression: case K.Decorator: case K.JsxOpeningElement: case K.JsxSelfClosingElement: case K.JsxOpeningFragment: return true;
    case K.BinaryExpression: return n.operatorToken?.kind === K.InstanceOfKeyword;
    default: return false;
  }
}
function isCalleeOf(n: Node, kinds: number[]): boolean {
  const t = climbPastPropertyAccess(n); const p = t.parent as N | undefined;
  return !!p && kinds.includes(p.kind) && (p.kind === K.Decorator ? p.expression : p.expression) === t;
}
const isNewTarget = (n: Node) => isCalleeOf(n, [K.NewExpression]);
const isCallOrNewTarget = (n: Node) => isCalleeOf(n, [K.CallExpression, K.NewExpression, K.Decorator]);
const isNameOfFunctionDeclaration = (n: Node) => isId(n) && isFunctionLike(n.parent) && (n.parent as N).name === n;

function ancestorCallLike(n: Node): N | undefined {
  let t: Node | undefined = n; while (t && isRightSideOfPropertyAccess(t)) t = t.parent;
  const c = t?.parent as N | undefined; return c && isCallLike(c) && invokedExpression(c) === t ? c : undefined;
}

/** `exports.x = …`, `this.x = …`, `a.b = …`, `X.prototype.y = …`: TS 6 `getAssignmentDeclarationKind` (JS files only, except `Property`). */
const Assign = { None: 0, ExportsProperty: 1, ModuleExports: 2, PrototypeProperty: 3, ThisProperty: 4, Property: 5, Prototype: 6, DefineValue: 7, DefineExports: 8, DefinePrototype: 9 } as const; type Assign = number;
const isExportsId = (n: N) => isId(n) && n.text === 'exports';
const isModuleExports = (n: N) => (isPA(n) || isEA(n)) && isId(n.expression) && n.expression.text === 'module' && accessName(n) === 'exports';
function accessName(n: N): string | undefined { if (isPA(n)) return (n.name as N).text; const a = n.argumentExpression as N | undefined; return isStrLike(a) || a?.kind === K.NumericLiteral ? a.text : undefined; }
function inJs(n: Node): boolean { const f = n.getSourceFile().fileName; return /\.(js|jsx|mjs|cjs)$/.test(f); }
function assignmentKind(e: N): Assign {
  let k: number = Assign.None;
  if (e.kind === K.CallExpression) {
    const callee = e.expression as N; const args = e.arguments as N[] | undefined;
    if (!(isPA(callee) && isId(callee.expression) && callee.expression.text === 'Object' && (callee.name as N).text === 'defineProperty' && args?.length === 3 && isStrLike(args[1]))) return Assign.None;
    const ent = args[0]; k = isExportsId(ent) || isModuleExports(ent) ? Assign.DefineExports : (isPA(ent) || isEA(ent)) && accessName(ent) === 'prototype' ? Assign.DefinePrototype : Assign.DefineValue;
  } else if (isBin(e)) {
    const left = e.left as N;
    if (e.operatorToken?.kind !== K.EqualsToken || !(isPA(left) || isEA(left))) return Assign.None;
    if (accessName(left) === 'prototype' && e.right?.kind === K.ObjectLiteralExpression) k = Assign.Prototype;
    else if (isModuleExports(left)) k = Assign.ModuleExports;
    else if (isExportsId(left.expression) || isModuleExports(left.expression)) k = Assign.ExportsProperty;
    else if (left.expression?.kind === K.ThisKeyword) k = Assign.ThisProperty;
    else if ((isPA(left.expression) || isEA(left.expression)) && accessName(left.expression) === 'prototype') k = Assign.PrototypeProperty;
    else k = Assign.Property;
  } else return Assign.None;
  return k === Assign.Property || inJs(e) ? k : Assign.None;
}
const accessArgOrName = (n: N): Node | undefined => (isPA(n) ? n.name : n.argumentExpression);

/** TS 6 `getNameOfDeclaration`. */
export function nameOfDeclaration(d: N | undefined): Node | undefined {
  if (!d) return undefined;
  const own = ((): Node | undefined => {
    switch (d.kind) {
      case K.Identifier: return d;
      case K.CallExpression: case K.BinaryExpression: {
        const a = assignmentKind(d);
        if (a === Assign.ExportsProperty || a === Assign.ThisProperty || a === Assign.Property || a === Assign.PrototypeProperty) return accessArgOrName(d.left);
        if (a === Assign.DefineValue || a === Assign.DefineExports || a === Assign.DefinePrototype) return (d.arguments as N[])[1];
        return undefined;
      }
      case K.ExportAssignment: return isId(d.expression) ? d.expression : undefined;
      case K.ElementAccessExpression: return isStrLike(d.argumentExpression) || d.argumentExpression?.kind === K.NumericLiteral ? d.argumentExpression : undefined;
      default: return d.name as Node | undefined;
    }
  })();
  if (own) return own;
  if (d.kind === K.FunctionExpression || d.kind === K.ArrowFunction || d.kind === K.ClassExpression) {
    const p = d.parent as N | undefined; if (!p) return undefined;
    if (p.kind === K.PropertyAssignment || p.kind === K.BindingElement) return p.name;
    if (isBin(p) && p.right === d) { if (isId(p.left)) return p.left; if (isPA(p.left) || isEA(p.left)) return accessArgOrName(p.left); }
    else if (p.kind === K.VariableDeclaration && isId(p.name)) return p.name;
  }
  return undefined;
}

/** TS 6 `isExpandoDeclaration`: a JS `f.prop = …` property assignment. */
function isExpando(d: N): boolean {
  if (!(isBin(d) || isPA(d) || isEA(d) || isId(d) || d.kind === K.CallExpression)) return false;
  for (let p: N | undefined = d; p; p = p.parent as N | undefined) {
    if (isBin(p) && p.operatorToken?.kind === K.EqualsToken) return assignmentKind(p) === Assign.Property;
    if (!(isBin(p) || isPA(p) || isEA(p) || isId(p) || p.kind === K.CallExpression)) return false;
  }
  return false;
}

export class Ls {
  readonly project: Project;
  constructor(project: Project) { this.project = project; }
  private get checker() { return this.project.checker; }
  private resolve(h: NodeHandle | undefined): N | undefined { return h ? (h.resolve(this.project) as N | undefined) : undefined; }
  private decls(s: TsSymbol | undefined): N[] { return (s?.declarations ?? []).map((h) => this.resolve(h)).filter((x): x is N => !!x); }
  private at(d: N): At { const sf = d.getSourceFile(); const name = nameOfDeclaration(d) ?? d; return { fileName: sf.fileName, start: name.getStart(sf), end: name.getEnd() }; }

  sourceFile(file: string): SourceFile | undefined { return this.project.program.getSourceFile(file); }

  /** TS 6 `getSymbol`: aliases are skipped (to the aliased symbol) unless the node is a namespace import's use. TS 7's `getAliasedSymbol` stops at a
   *  CommonJS `module.exports = { name }` shorthand that TS 6 resolved through, so that last hop is taken here. */
  private symbolOf(node: N): TsSymbol | undefined {
    const s = this.checker.getSymbolAtLocation(node); if (!s?.declarations.length) return s;
    if (!(s.flags & SymbolFlags.Alias) || !this.shouldSkipAlias(node, this.resolve(s.declarations[0]))) return s;
    let a: TsSymbol | undefined = this.checker.getAliasedSymbol(s);
    if (!a || this.checker.isUnknownSymbol(a) || !a.declarations.length) return s;
    for (const seen = new Set<number>(); a && !seen.has(a.id);) {
      seen.add(a.id); const ds = this.decls(a);
      if (ds.length !== 1 || ds[0].kind !== K.ShorthandPropertyAssignment) break;
      const v = this.checker.getShorthandAssignmentValueSymbol(ds[0]); if (!v?.declarations.length) break;
      a = v.flags & SymbolFlags.Alias ? this.checker.getAliasedSymbol(v) : v;
    }
    return a && a.declarations.length ? a : s;
  }
  private shouldSkipAlias(node: N, decl: N | undefined): boolean {
    if (!isId(node) && !(node.kind === K.StringLiteral && (node.parent?.kind === K.ImportSpecifier || node.parent?.kind === K.ExportSpecifier))) return false;
    if (node.parent === decl) return true;
    return decl?.kind !== K.NamespaceImport;
  }

  /** TS 6 `getDefinitionAtPosition` for an identifier (or other property name) at `pos`. */
  definitionsAt(file: string, pos: number): At[] {
    const sf = this.sourceFile(file); if (!sf) return [];
    const node = getTouchingPropertyName(sf, pos) as N; if (!node || node === (sf as Node)) return [];
    const symbol = this.symbolOf(node);
    // TS 7 gives no symbol to the property a JavaScript `this.p = …` or `F.prototype.p = …` assignment declares; TS 6 answered with that name itself.
    if (!symbol) { const pa = node.parent as N | undefined; return isId(node) && isPA(pa) && pa.name === node && isBin(pa.parent) && pa.parent.operatorToken?.kind === K.EqualsToken && pa.parent.left === pa && /\.(js|jsx|cjs|mjs)$/.test(sf.fileName) ? [this.at(node)] : []; }
    const called = this.calledDeclaration(node);
    if (called && !((node.parent?.kind === K.JsxOpeningElement || node.parent?.kind === K.JsxSelfClosingElement) && (isClassLike(called) || called.kind === K.Constructor))) {
      const sig = this.at(called); let filter = (d: N) => !same(d, called);
      if (this.matchesSignature(symbol, called)) {
        if (called.kind !== K.Constructor) return [sig];
        filter = (d: N) => !same(d, called) && isClassLike(d);
      }
      const defs = this.fromSymbol(symbol, node, filter);
      return node.kind === K.SuperKeyword ? [sig, ...defs] : [...defs, sig];
    }
    if (node.parent?.kind === K.ShorthandPropertyAssignment) {
      const v = this.checker.getShorthandAssignmentValueSymbol(this.resolve(symbol.valueDeclaration) ?? node.parent);
      return [...this.decls(v).map((d) => this.at(d)), ...(v ? this.expandoExportDecls(v).map((d) => { const l = (d as N).left as N; const f = l.getSourceFile(); return { fileName: f.fileName, start: l.getStart(f), end: l.getEnd() }; }) : []), ...this.fromObjectLiteralElement(node)];
    }
    const p = node.parent as N;
    if ((isId(node) || isStrLike(node) || node.kind === K.NumericLiteral || node.kind === K.PrivateIdentifier || node.kind === K.ComputedPropertyName)
      && p?.kind === K.BindingElement && p.parent?.kind === K.ObjectBindingPattern && node === (p.propertyName ?? p.name)) {
      const name = propertyNameText(node); if (name === undefined) return [];
      const t = this.checker.getTypeAtLocation(p.parent); if (!t) return [];
      const types = t.isUnionType() ? (t.getTypes() ?? []) : [t];
      return types.flatMap((x) => { const prop = this.checker.getPropertyOfType(x, name); return prop ? this.fromSymbol(prop, node) : []; });
    }
    const obj = this.fromObjectLiteralElement(node);
    return obj.length ? obj : this.fromSymbol(symbol, node);
  }

  /** The `Name.member = …` assignments of a JavaScript function or class: TS 7 keeps them as its exports (TS 6 listed them among its declarations). */
  private expandoExportDecls(symbol: TsSymbol): N[] {
    if (!(symbol.flags & (SymbolFlags.Function | SymbolFlags.Class))) return [];
    return [...symbol.getExports().values()].flatMap((ex) => this.decls(ex)).filter((d) => d.kind === K.BinaryExpression);
  }

  /** `Object.defineProperty(exports, 'name', …)` calls of the file: the string literal declares the property (TS 6 answers from its quote). */
  private definePropertySites(sf: SourceFile, name: string): At[] {
    const out: At[] = []; const v = (n: N): void => {
      if (n.kind === K.CallExpression && isPA(n.expression as N) && ((n.expression as N).name as N).text === 'defineProperty' && ((n.expression as N).expression as N).text === 'Object') {
        const [t, k] = n.arguments as N[]; if (t && k && isId(t) && t.text === 'exports' && k.kind === K.StringLiteral && k.text === name) out.push({ fileName: sf.fileName, start: k.getStart(sf), end: k.getEnd() });
      }
      n.forEachChild(v);
    }; v(sf as unknown as N); return out;
  }

  private calledDeclaration(node: N): N | undefined {
    const c = ancestorCallLike(node); if (!c) return undefined;
    const sig = this.checker.getResolvedSignature(c); const d = this.resolve(sig?.declaration);
    return d && isFunctionLike(d) && d.kind !== K.FunctionType ? d : undefined;
  }
  /** TS 6 `symbolMatchesSignature` over the root symbol: TS 7 has no `getRootSymbols`, so the symbol itself is compared (by its declarations). */
  private matchesSignature(s: TsSymbol, called: N): boolean {
    const ds = this.decls(s); const has = (n: N | undefined) => !!n && ds.some((d) => same(d, n));
    if (has(called)) return true;
    if (called.kind === K.Constructor && has(called.parent as N)) return true;   // s === called.symbol.parent (the class)
    const p = called.parent as N | undefined; if (isBin(p) && p.operatorToken?.kind === K.EqualsToken) return true;
    return !!p && !isCallLike(p) && has(p);
  }
  private fromObjectLiteralElement(node: N): At[] {
    const el = containingObjectLiteralElement(node); if (!el) return [];
    const ct = this.checker.getContextualType(el.parent as any); if (!ct) return [];
    const t = this.checker.getNonNullableType(ct) ?? ct; const name = propertyNameText(el.name); if (name === undefined) return [];
    const props = t.isUnionType() ? (t.getTypes() ?? []).map((x) => this.checker.getPropertyOfType(x, name)).filter((x): x is TsSymbol => !!x) : [this.checker.getPropertyOfType(t, name)].filter((x): x is TsSymbol => !!x);
    return props.flatMap((s) => this.fromSymbol(s, node));
  }
  /** TS 6 `getDefinitionFromSymbol`. */
  private fromSymbol(symbol: TsSymbol, node: N, filter?: (d: N) => boolean): At[] {
    const all = this.decls(symbol); const filtered = filter ? all.filter(filter) : all;
    if (!filter) {
      if (symbol.flags & SymbolFlags.Class && !(symbol.flags & (SymbolFlags.Function | SymbolFlags.Variable)) && (isNewTarget(node) || node.kind === K.ConstructorKeyword)) {
        const cls = filtered.find(isClassLike); const r = cls && this.signatureDefs(((cls.members as N[] | undefined) ?? []), true); if (r) return r;
      }
      if (isCallOrNewTarget(node) || isNameOfFunctionDeclaration(node)) { const r = this.signatureDefs(filtered, false); if (r) return r; }
    }
    if (all.length === 1 && all[0].kind === K.SourceFile && isId(node)) {
      // TS 6 resolved `exports` in `module.exports = …` to the `export=` symbol, declared by that assignment, unless an object literal is assigned
      // (then the file's own symbol, as TS 7 has it).
      const own = node.parent; const assigned = isModuleExports(own) && isBin(own.parent) && own.parent.operatorToken?.kind === K.EqualsToken && own.parent.left === own;
      if ((node.text === 'exports' || node.text === 'module') && assigned) {
        const rhs = own.parent.right as N;
        if (rhs.kind === K.ClassExpression && rhs.name) return [this.at(rhs)];
        // TS 6: `module.exports = name` is an alias to `name`; an object literal of shorthand properties only has no export= of its own; anything else is the assignment.
        if (isId(rhs)) { const t = this.decls(this.checker.getSymbolAtLocation(rhs)).filter((d) => d.kind !== K.SourceFile); if (t.length) return t.map((d) => this.at(d)); }
        else if (rhs.kind !== K.ObjectLiteralExpression || (rhs.properties as N[]).some((x) => x.kind !== K.ShorthandPropertyAssignment)) return [{ fileName: all[0].fileName, start: own.parent.getStart(all[0]), end: own.parent.getEnd() }];
      }
      if (node.text === 'module') return moduleDefs(all[0], node);
      // TS 6 answered a bare `exports` in `exports.x = …` with the property it assigns.
      if (node.text === 'exports' && (isPA(own) || isEA(own)) && own.expression === node && isBin(own.parent) && own.parent.operatorToken?.kind === K.EqualsToken && own.parent.left === own && isPA(own)) {
        // `exports.x = name` and `exports.x = class X {}` alias their target in TS 6; `Object.defineProperty(exports, 'x', …)` also declares `x`.
        const rhs = own.parent.right as N; const prop = [{ fileName: all[0].fileName, start: own.name.getStart(all[0]), end: own.name.getEnd() }];
        const aliased = isId(rhs) ? this.decls(this.checker.getSymbolAtLocation(rhs)).filter((d) => d.kind !== K.SourceFile).map((d) => this.at(d)) : rhs.kind === K.ClassExpression && rhs.name ? [this.at(rhs)] : [];
        const defs = this.definePropertySites(all[0], (own.name as N).text);
        return [...(aliased.length ? aliased : prop), ...defs];
      }
    }
    const without = filtered.filter((d) => !isExpando(d));
    return (without.length ? without : filtered).map((d) => this.at(d));
  }
  private signatureDefs(decls: N[], ctors: boolean): At[] | undefined {
    const ds = decls.filter((d) => (ctors ? d.kind === K.Constructor : isFunctionLike(d))); if (!ds.length) return undefined;
    const body = ds.filter((d) => !!d.body); return body.length ? body.map((d) => this.at(d)) : [this.at(ds[ds.length - 1])];
  }

  /** References of the `exports` of `module.exports` (TS 6): the assignments of the file; from an assignment also the module specifiers naming the file, flagged
   *  `isDefinition`; from a read of `module.exports` the read itself and the assignments. */
  private moduleExportsReferences(node: N): Array<{ references: Array<At & { isDefinition: boolean }> }> | undefined {
    const p = node.parent as N | undefined; const sf = node.getSourceFile();
    if (!isId(node) || node.text !== 'exports' || !p || !isPA(p) || p.name !== node || !isModuleExports(p) || !/\.(js|jsx|cjs|mjs)$/.test(sf.fileName)) return undefined;
    const isAssign = (n: N) => isBin(n.parent) && n.parent.operatorToken?.kind === K.EqualsToken && n.parent.left === n;
    const binds = (n: N) => { const r = n.right as N; return r.kind !== K.ObjectLiteralExpression || (r.properties as N[]).some((x) => x.kind !== K.ShorthandPropertyAssignment); };
    const targets: N[] = []; const v = (n: N): void => { if (isBin(n) && n.operatorToken?.kind === K.EqualsToken && isModuleExports(n.left as N) && binds(n)) targets.push(n.left as N); n.forEachChild(v); }; v(sf as unknown as N);
    const at = (n: N, isDefinition: boolean) => { const f = n.getSourceFile(); const q = isStrLike(n) ? 1 : 0; return { fileName: f.fileName, start: n.getStart(f) + q, end: n.getEnd() - q, isDefinition }; };
    if (isAssign(p)) { if (!binds(p.parent as N)) return [{ references: [at(node, false)] }]; return [{ references: [...targets.map((t) => at(t, false)), ...this.moduleSpecifierSites(sf).map((n) => at(n, true))] }]; }
    return [{ references: [at(node, false), ...targets.map((t) => at(t, false))] }];
  }

  /** `exports.x = …` in a JavaScript file: TS 6 also lists the places that take `x` out of `require('./file')`: a destructured binding, or a property access on the variable. */
  private requireConsumerReferences(node: N): Array<At & { isDefinition: boolean }> {
    const p = node.parent as N | undefined; const sf = node.getSourceFile();
    if (!isId(node) || !isPA(p) || p.name !== node || !(isExportsId(p.expression as N) || isModuleExports(p.expression as N)) || !/\.(js|jsx|cjs|mjs)$/.test(sf.fileName)) return [];
    const out: Array<At & { isDefinition: boolean }> = []; const name = node.text;
    const add = (n: N) => { const f = n.getSourceFile(); out.push({ fileName: f.fileName, start: n.getStart(f), end: n.getEnd(), isDefinition: false }); };
    for (const lit of this.moduleSpecifierSites(sf)) {
      const call = lit.parent as N; const decl = call?.kind === K.CallExpression ? (call.parent as N) : undefined;
      if (decl?.kind !== K.VariableDeclaration || decl.initializer !== call) continue;
      const target = decl.name as N;
      if (target.kind === K.ObjectBindingPattern) { for (const el of target.elements as N[]) { const key = (el.propertyName ?? el.name) as N; if (isId(key) && key.text === name && !el.dotDotDotToken) add(key); } }
      else if (isId(target)) {
        const t = target.getSourceFile();
        for (const g of this.checker.getReferencedSymbolsForNode(target, target.getStart(t))) for (const h of g.references) { const r = this.resolve(h); if (r && isPA(r.parent as N) && (r.parent as N).expression === r && ((r.parent as N).name as N).text === name) add((r.parent as N).name as N); }
      }
    }
    return out;
  }

  /** TS 6 `findReferences` as (group definition, references with `isDefinition`). `isDefinition` follows TS 6 `isDeclarationOfSymbol`. */
  referencesAt(file: string, pos: number): Array<{ references: Array<At & { isDefinition: boolean }> }> {
    const sf = this.sourceFile(file); if (!sf) return [];
    const node = getTouchingPropertyName(sf, pos) as N; if (!node || node === (sf as Node)) return [];
    const mer = this.moduleExportsReferences(node); if (mer) return mer;
    const extra = this.requireConsumerReferences(node);
    // TS 6 `findReferencedSymbols`: `isDefinition` is "declares the symbol at the queried node", for every group, and only when the queried node is
    // itself a declaration name (`isDefinitionForReference`); queried anywhere else, no reference is a definition (TS 6 left the flag unset).
    const q = declarationFromName(node) ? this.checker.getSymbolAtLocation(node) : undefined; const qd = q ? this.decls(q) : undefined;
    const groups = this.checker.getReferencedSymbolsForNode(node, pos).map((e) => {
      return { references: e.references.map((h) => this.resolve(h)).filter((r): r is N => !!r).map((r) => {
        // TS 6 spans a string-literal reference (`T['key']`, an import path) inside its quotes.
        const rsf = r.getSourceFile(); const q1 = isStrLike(r) ? 1 : 0;
        // TS 6 spans the CommonJS target `module.exports = <class|function>` from `module`.
        const me = isId(r) && r.text === 'exports' && isModuleExports(r.parent) && isBin(r.parent.parent) && r.parent.parent.left === r.parent && [K.ClassExpression, K.FunctionExpression, K.ArrowFunction].includes((r.parent.parent.right as N).kind) ? (r.parent as N) : undefined;
        return { fileName: rsf.fileName, start: (me ?? r).getStart(rsf) + q1, end: r.getEnd() - q1, isDefinition: !!qd && isDeclarationOf(r, qd) };
      }) };
    });
    return extra.length ? [...groups, { references: extra }] : groups;
  }

  /** CommonJS `module.exports`, `exports` and `Object.defineProperty(exports, …)` stand for the file's export: TS 6 lists the `module.exports = …` assignments of the file
   *  and, from an assignment or a bare `exports`, the module specifiers (`require('./f')`, `import … from './f'`) that name the file. */
  moduleExportsSites(node: N): At[] | undefined {
    if (!isId(node)) return undefined;
    const p = node.parent as N | undefined; const sf = node.getSourceFile();
    if (!/\.(js|jsx|cjs|mjs)$/.test(sf.fileName)) return undefined;
    const site = (n: N): At => { const f = n.getSourceFile(); const q = isStrLike(n) ? 1 : 0; return { fileName: f.fileName, start: n.getStart(f) + q, end: n.getEnd() - q }; };
    // TS 6 gives `module.exports = { a, b }` (an object literal of shorthand properties only, or an empty one) no export of its own: the properties are the exports.
    const binds = (n: N) => { const r = n.right as N; return r.kind !== K.ObjectLiteralExpression || (r.properties as N[]).some((x) => x.kind !== K.ShorthandPropertyAssignment); };
    const assignments = (): N[] => { const out: N[] = []; const v = (n: N): void => { if (isBin(n) && n.operatorToken?.kind === K.EqualsToken && isModuleExports(n.left as N) && binds(n)) out.push(n.left as N); n.forEachChild(v); }; v(sf as unknown as N); return out; };
    const isAssignTarget = (n: N) => isBin(n.parent) && n.parent.operatorToken?.kind === K.EqualsToken && n.parent.left === n;
    if ((node.text === 'module' || node.text === 'exports') && p && isModuleExports(p) && (isPA(p) ? (p.expression === node || p.name === node) : false)) {
      if (isAssignTarget(p) && !binds(p.parent as N)) return [];
      if (node.text === 'module' && !isAssignTarget(p)) return [];   // TS 6 resolves the `module` of a read of `module.exports` to nothing
      const sites = assignments().map(site); return isAssignTarget(p) ? [...sites, ...this.moduleSpecifierSites(sf).map(site)] : sites;
    }
    // `exports.x = …`: TS 6 answers for the property.
    if (node.text === 'exports' && isPA(p) && p.expression === node && !isModuleExports(p) && isId(p.name as N)) return this.implementationsAt(sf.fileName, (p.name as N).getStart(sf));
    // A bare `module` (`typeof module`) has no export of its own.
    if (node.text === 'module' && !(isPA(p) && isModuleExports(p))) { const sy = this.checker.getSymbolAtLocation(node); if (!sy?.declarations.length || sy.declarations.every((d) => this.resolve(d)?.kind === K.SourceFile)) return []; }
    if (node.text === 'exports' && !(isPA(p) && p.name === node) && !(isPA(p) && p.expression === node)) {
      const sym = this.checker.getSymbolAtLocation(node);
      if (sym?.declarations.some((d) => { const k = this.resolve(d)?.kind; return k === K.VariableDeclaration || k === K.Parameter || k === K.BindingElement; })) return undefined;   // a variable that is merely named `exports`
      const out = this.moduleSpecifierSites(sf).map(site);
      return isAssignTarget(node) ? [...assignments().map(site), ...out, ...this.requireDeclarations(sf).map(site)] : out;
    }
    return undefined;
  }
  private moduleSpecifierSites(target: SourceFile): N[] {
    const out: N[] = [];
    for (const name of this.project.program.getSourceFileNames()) {
      if (/\/lib\.[^/]*\.d\.ts$/.test(name)) continue;
      const sf = this.sourceFile(name); if (!sf) continue;
      const v = (n: N): void => {
        if ((n.kind === K.StringLiteral || n.kind === K.NoSubstitutionTemplateLiteral) && this.isModuleReference(n)) {
          const s = this.checker.getSymbolAtLocation(n); const d = s?.declarations.length ? this.resolve(s.declarations[0]) : undefined;
          if (d?.kind === K.SourceFile && d.fileName === target.fileName) out.push(n);
        }
        n.forEachChild(v);
      };
      v(sf as unknown as N);
    }
    return out;
  }
  private isModuleReference(n: N): boolean {
    const p = n.parent as N | undefined; if (!p) return false;
    if (p.kind === K.ImportDeclaration || p.kind === K.ExportDeclaration || p.kind === K.ExternalModuleReference || p.kind === K.ImportType || p.kind === K.LiteralType) return true;
    return p.kind === K.CallExpression && (p.arguments as N[])[0] === n && ((p.expression as N).kind === K.ImportKeyword || ((p.expression as N).kind === K.Identifier && (p.expression as N).text === 'require'));
  }
  /** `const x = require('./f')`: the variable declarations whose initializer requires the file. */
  private requireDeclarations(target: SourceFile): N[] {
    return this.moduleSpecifierSites(target).map((n) => n.parent as N).filter((c) => c?.kind === K.CallExpression && c.parent?.kind === K.VariableDeclaration && (c.parent as N).initializer === c && isId((c.parent as N).name as N)).map((c) => (c.parent as N).name as N);
  }

  /** TS 6 `getImplementationAtPosition`. TS 7 has no implementation request, so this follows TS 6 `Core.getReferencedSymbolsForNode` in `implementations` mode:
   *  find-references supplies the candidate locations, `relatedTo` keeps those that TS 6's search set reaches (the queried symbol itself or a symbol that
   *  inherits it, never a base), `implementationEntries` applies `addImplementationReferences`, and the TS 6 queue then re-queries every entry. */
  implementationsAt(file: string, pos: number): At[] {
    const sf = this.sourceFile(file); if (!sf) return [];
    const node = getTouchingPropertyName(sf, pos) as N; if (!node || node === (sf as Node)) return [];
    const parent = node.parent as N | undefined;
    const cjs = this.moduleExportsSites(node); if (cjs) return cjs;
    const first = this.implementationEntryNodes(node);
    let entries: N[];
    if (parent?.kind === K.PropertyAccessExpression || parent?.kind === K.BindingElement || parent?.kind === K.ElementAccessExpression || node.kind === K.SuperKeyword) entries = first;
    else {
      entries = []; const seen = new Set<string>(); const queue = [...first];
      for (let e = queue.shift(); e; e = queue.shift()) {
        const key = `${e.getSourceFile().fileName}:${e.kind}:${e.pos}:${e.end}`; if (seen.has(key)) continue; seen.add(key);
        entries.push(e); queue.push(...this.implementationEntryNodes(e));
      }
    }
    const out: At[] = []; const have = new Set<string>();
    for (const d of entries) {
      const f = d.getSourceFile(); const nm = d.name && d.kind !== K.PropertyAccessExpression ? (d.name as N) : d; const q1 = isStrLike(nm) ? 1 : 0; const a = { fileName: f.fileName, start: nm.getStart(f) + q1, end: nm.getEnd() - q1 };
      const k = `${a.fileName}:${a.start}`; if (!have.has(k)) { have.add(k); out.push(a); }
    }
    return out;
  }

  /** TS 6 `getImplementationReferenceEntries`. */
  private implementationEntryNodes(node: N): N[] {
    if (node.kind === K.SourceFile) return [];
    const parent = node.parent as N | undefined;
    if (parent?.kind === K.ShorthandPropertyAssignment) return this.shorthandValueDeclarations(node);
    if (node.kind === K.SuperKeyword || (isPA(parent) && parent.expression?.kind === K.SuperKeyword && parent.name === node)) {
      const s = this.checker.getSymbolAtLocation(node); const d = this.resolve(s?.valueDeclaration); return d ? [d] : [];
    }
    // A declaration node (a class reached through a heritage clause) is queried through its name; an expression without a name has no symbol.
    const q = DECLARATION.has(node.kind) && node.name && isId(node.name) ? (node.name as N) : node;
    const symbol = this.resolvedAlias(this.checker.getSymbolAtLocation(q)); if (!symbol) return [];
    // TS 6 `populateSearchSymbolSet` without base types: an object-literal property searches the contextual property it implements.
    let search = symbol; let from: N = q; const el = containingObjectLiteralElement(q);
    if (el) {
      const ct = this.checker.getContextualType(el.parent as N); const name = propertyNameText(el.name);
      if (ct && name !== undefined) {
        const t = this.checker.getNonNullableType(ct) ?? ct; const types = t.isUnionType() ? (t.getTypes() ?? []) : [t];
        for (const x of types) { const p = this.checker.getPropertyOfType(x, name); const d = p && this.decls(p)[0]; if (p && d) { search = p; from = nameOfDeclaration(d) ?? d; break; } }
      }
    }
    // TS 6 `getParentSymbolsOfPropertyAccess`: `x.m` with `x` typed by a class or interface that does not own `m` restricts the derived symbols.
    let parents: TsSymbol[] | undefined;
    if (isRightSideOfPropertyAccess(q)) {
      const lhs = this.checker.getTypeAtLocation((q.parent as N).expression); const ts = !lhs ? [] : lhs.isUnionType() || lhs.isIntersectionType() ? (lhs.getTypes() ?? []) : lhs.getSymbol()?.id === symbol.getParent()?.id ? [] : [lhs];
      const ps = ts.map((t) => t.getSymbol()).filter((s): s is TsSymbol => !!s && !!(s.flags & (SymbolFlags.Class | SymbolFlags.Interface))); parents = ps.length ? ps : undefined;
    }
    const sfq = from.getSourceFile(); const out: N[] = []; const seenTyped = new Set<N>();
    const add = (n: N) => { if (!out.some((o) => same(o, n))) out.push(n); };
    // The queried node is a reference to its own symbol; TS 7 find-references omits it for a property of a mapped type.
    const candidates: N[] = [q]; for (const g of this.checker.getReferencedSymbolsForNode(from, from.getStart(sfq))) for (const h of g.references) { const r = this.resolve(h); if (r && !candidates.some((c) => same(c, r))) candidates.push(r); }
    // A CommonJS `module.exports = { Circle }` property reached through a `require` binding stands for the class it shorthands: that class is searched too.
    const searches = [search]; const rawQ = this.checker.getSymbolAtLocation(q); if (rawQ && rawQ !== symbol && rawQ.id !== symbol.id) searches.push(rawQ);
    const sd = this.decls(search).find((d) => d.kind === K.ShorthandPropertyAssignment);
    const sv = sd && this.checker.getShorthandAssignmentValueSymbol(sd); if (sv) searches.push(sv);
    for (const r of candidates) if (searches.some((s) => this.relatedTo(r, s, parents))) this.addImplementationReferences(r, add, seenTyped);
    return out;
  }

  private resolvedAlias(s: TsSymbol | undefined): TsSymbol | undefined {
    if (!s || !(s.flags & SymbolFlags.Alias)) return s;
    const a = this.checker.getAliasedSymbol(s); return a && !this.checker.isUnknownSymbol(a) && a.declarations.length ? a : s;
  }
  /** Same symbol: TS 7 returns a different symbol object for a property reached through an instance type, so declarations are compared as well. */
  private sameSymbol(a: TsSymbol | undefined, b: TsSymbol | undefined): boolean {
    if (!a || !b) return false; if (a.id === b.id) return true;
    const key = (d: N) => `${d.getSourceFile().fileName}:${d.pos}:${d.end}`; const ka = new Set(this.decls(a).map(key));
    return ka.size > 0 && this.decls(b).some((d) => ka.has(key(d)));
  }
  /** TS 6 `forEachRelatedSymbol` (no rename), the part a search for `search` reaches: `r`'s symbol is `search`, or inherits it through its class or interface bases. */
  private relatedTo(r: N, search: TsSymbol, parents: TsSymbol[] | undefined): boolean {
    const spec = r.parent?.kind === K.ImportSpecifier || r.parent?.kind === K.ExportSpecifier;
    const raw = this.checker.getSymbolAtLocation(r); if (!raw) return false;
    // A shorthand `{ x }` refers to the variable or binding `x`: TS 6 relates it to that symbol.
    if (r.parent?.kind === K.ShorthandPropertyAssignment) { const v = this.checker.getShorthandAssignmentValueSymbol(r.parent); if (v && this.sameSymbol(v, search)) return true; }
    if (spec) {
      if (this.sameSymbol(raw, search)) return true;
      if (!(raw.flags & SymbolFlags.Alias)) return false;
      return this.sameSymbol(this.checker.getImmediateAliasedSymbol(raw), search) || this.sameSymbol(this.resolvedAlias(raw), search);
    }
    // TS 6 relates an object-literal property to the property its contextual type declares.
    const el = containingObjectLiteralElement(r);
    if (el) {
      const ct = this.checker.getContextualType(el.parent as N); const name = propertyNameText(el.name);
      if (ct && name !== undefined) {
        const t = this.checker.getNonNullableType(ct) ?? ct;
        for (const x of t.isUnionType() ? (t.getTypes() ?? []) : [t]) {
          const p = this.checker.getPropertyOfType(x, name); if (!p) continue;
          if (this.sameSymbol(p, search)) return true;
          const o = p.getParent(); if (o && (o.flags & (SymbolFlags.Class | SymbolFlags.Interface)) && this.baseHas(o, name, search, new Set())) return true;
        }
      }
    }
    // A CommonJS `const x = require('./f')` that find-references of the search symbol lists is an alias of it (TS 6 and TS 7 agree on that alias, e.g. `module.exports = factory()`).
    if ((raw.flags & SymbolFlags.Alias) && r.parent?.kind === K.VariableDeclaration && (r.parent as N).name === r && ((r.parent as N).initializer as N | undefined)?.kind === K.CallExpression && /\.(js|jsx|cjs|mjs)$/.test(r.getSourceFile().fileName)) return true;
    const sr = this.resolvedAlias(raw)!;
    if (this.sameSymbol(sr, search)) return true;
    const owner = sr.getParent(); if (!owner || !(owner.flags & (SymbolFlags.Class | SymbolFlags.Interface))) return false;
    if (parents && !parents.some((p) => this.inheritsFrom(owner, p, new Set()))) return false;
    return this.baseHas(owner, sr.name, search, new Set());
  }
  private superTypeNodes(d: N): N[] {
    if (d.kind !== K.ClassDeclaration && d.kind !== K.ClassExpression && d.kind !== K.InterfaceDeclaration) return [];
    return ((d.heritageClauses as N[] | undefined) ?? []).flatMap((h) => (h.types as N[] | undefined) ?? []);
  }
  private baseHas(owner: TsSymbol, name: string, search: TsSymbol, seen: Set<number>): boolean {
    if (!(owner.flags & (SymbolFlags.Class | SymbolFlags.Interface)) || seen.has(owner.id)) return false; seen.add(owner.id);
    return this.decls(owner).some((d) => this.superTypeNodes(d).some((tn) => {
      const t = this.checker.getTypeAtLocation(tn); const ts = t?.getSymbol(); const p = ts && this.checker.getPropertyOfType(t!, name);
      return this.sameSymbol(p, search) || (!!ts && this.baseHas(ts, name, search, seen));
    }));
  }
  private inheritsFrom(sym: TsSymbol, parent: TsSymbol, seen: Set<number>): boolean {
    if (sym.id === parent.id) return true; if (seen.has(sym.id)) return false; seen.add(sym.id);
    return this.decls(sym).some((d) => this.superTypeNodes(d).some((tn) => { const ts = this.checker.getTypeAtLocation(tn)?.getSymbol(); return !!ts && this.inheritsFrom(ts, parent, seen); }));
  }
  private shorthandValueDeclarations(node: N): N[] {
    const ref = this.checker.getSymbolAtLocation(node); const vd = this.resolve(ref?.valueDeclaration); const v = vd && this.checker.getShorthandAssignmentValueSymbol(vd);
    // TS 6 lists every value declaration of the symbol, which in JavaScript includes the `Name.member = …` assignments of a function or class.
    return v ? [...this.decls(v).filter((d) => d.kind !== K.InterfaceDeclaration && d.kind !== K.TypeAliasDeclaration), ...this.expandoExportDecls(v)] : [];
  }

  /** TS 6 `addImplementationReferences` and `isImplementation`. */
  private addImplementationReferences(r: N, add: (n: N) => void, seenTyped: Set<N>): void {
    const p = r.parent as N | undefined; if (!p) return;
    if (DECLARATION.has(p.kind) && p.name === r && isImplementationDeclaration(p)) { add(r); return; }
    if (p.kind === K.ImportSpecifier || p.kind === K.ExportSpecifier) {
      // TS 6 adds the specifier's name that refers to the searched export itself: the renamed side (`propertyName`), or `export { x as y } from '…'`; a name without `propertyName` is not added.
      if (p.propertyName === r && (p.kind === K.ImportSpecifier || !!p.parent?.parent?.moduleSpecifier)) add(r);
      return;
    }
    if (!isId(r)) return;
    // A JSDoc `import('…').Name` type reference is itself reported (TS 6 treats the qualifier as a type having node).
    if (p.kind === K.ImportType && p.qualifier === r) { add(r); return; }
    if (p.kind === K.ShorthandPropertyAssignment) for (const d of this.shorthandValueDeclarations(r)) add(d);
    let c: N | undefined = r; while (c && (isId(c) || isPA(c))) c = c.parent as N | undefined;
    if (c?.kind === K.ExpressionWithTypeArguments) { const cls = c.parent?.parent as N | undefined; if (cls && (isClassLike(cls) || cls.kind === K.InterfaceDeclaration)) { add(cls); return; } }
    let typeNode: N = r; while (typeNode.parent && (typeNode.parent.kind === K.QualifiedName || isTypeNodeKind(typeNode.parent.kind) || isTypeElementKind(typeNode.parent.kind))) typeNode = typeNode.parent as N;
    const holder = typeNode.parent as N | undefined; if (!holder || holder.type !== typeNode || seenTyped.has(holder)) return; seenTyped.add(holder);
    const addIf = (e: N | undefined) => { if (e && isImplementationExpression(e)) add(e); };
    if (holder.initializer) addIf(holder.initializer);
    else if (isFunctionLike(holder) && holder.body) {
      const b = holder.body as N;
      if (b.kind === K.Block) forEachReturn(b, (s) => addIf(s.expression)); else addIf(b);
    } else if (holder.kind === K.TypeAssertionExpression || holder.kind === K.AsExpression || holder.kind === K.SatisfiesExpression) addIf(holder.expression);
  }
}

/** TS 7 declares a CommonJS file's `module` by the SourceFile; TS 6 declared it at the first `module` that roots an assignment target
 *  (`module.x = …`, `module.exports.y = …`), and answered a `module.exports = …` query with that assignment. No such assignment: no definition. */
function moduleDefs(sf: N, node: N): At[] {
  const rootsTarget = (id: N) => { let e = id; while (e.parent && (isPA(e.parent) || isEA(e.parent)) && e.parent.expression === e) e = e.parent; return e !== id && isBin(e.parent) && e.parent.operatorToken?.kind === K.EqualsToken && e.parent.left === e; };
  const own = node.parent; if (isModuleExports(own) && isBin(own.parent) && own.parent.operatorToken?.kind === K.EqualsToken && own.parent.left === own) return [{ fileName: sf.fileName, start: node.getStart(sf), end: node.getEnd() }];
  let first: N | undefined; const visit = (n: N): void => { if (first) return; if (isId(n) && n.text === 'module' && rootsTarget(n)) { first = n; return; } n.forEachChild(visit); };
  visit(sf); return first ? [{ fileName: sf.fileName, start: first.getStart(sf), end: first.getEnd() }] : [];
}

/** TS 6 `Core.isImplementation`: an ambient declaration other than an interface or type alias, a variable-like with an initializer, a function-like with a body, a class, module or enum. */
function isImplementationDeclaration(n: N): boolean {
  if (n.flags & NodeFlags.Ambient) return n.kind !== K.InterfaceDeclaration && n.kind !== K.TypeAliasDeclaration;
  if (VARIABLE_LIKE.has(n.kind)) return !!n.initializer;
  if (n.kind === K.FunctionDeclaration || n.kind === K.MethodDeclaration || n.kind === K.Constructor || n.kind === K.GetAccessor || n.kind === K.SetAccessor || n.kind === K.FunctionExpression || n.kind === K.ArrowFunction) return !!n.body;
  return isClassLike(n) || n.kind === K.ModuleDeclaration || n.kind === K.EnumDeclaration;
}
const VARIABLE_LIKE = new Set<number>([K.BindingElement, K.EnumMember, K.Parameter, K.PropertyAssignment, K.PropertyDeclaration, K.PropertySignature, K.ShorthandPropertyAssignment, K.VariableDeclaration]);
/** TS 6 `isImplementationExpression`, through parentheses. */
function isImplementationExpression(n: N): boolean {
  switch (n.kind) {
    case K.ParenthesizedExpression: return isImplementationExpression(n.expression);
    case K.ArrowFunction: case K.FunctionExpression: case K.ObjectLiteralExpression: case K.ClassExpression: case K.ArrayLiteralExpression: return true;
    default: return false;
  }
}
const isTypeNodeKind = (k: number): boolean => (k >= K.FirstTypeNode && k <= K.LastTypeNode) || [K.AnyKeyword, K.UnknownKeyword, K.NumberKeyword, K.BigIntKeyword, K.ObjectKeyword, K.BooleanKeyword, K.StringKeyword, K.SymbolKeyword, K.VoidKeyword, K.UndefinedKeyword, K.NeverKeyword, K.IntrinsicKeyword, K.ExpressionWithTypeArguments].includes(k);
const isTypeElementKind = (k: number): boolean => [K.ConstructSignature, K.CallSignature, K.PropertySignature, K.MethodSignature, K.IndexSignature, K.GetAccessor, K.SetAccessor].includes(k);
/** TS 6 `forEachReturnStatement`. */
function forEachReturn(body: N, f: (s: N) => void): void {
  const visit = (n: N): void => {
    switch (n.kind) {
      case K.ReturnStatement: f(n); return;
      case K.CaseBlock: case K.CaseClause: case K.DefaultClause: case K.Block: case K.IfStatement: case K.DoStatement: case K.WhileStatement: case K.ForStatement: case K.ForInStatement: case K.ForOfStatement:
      case K.WithStatement: case K.SwitchStatement: case K.LabeledStatement: case K.TryStatement: case K.CatchClause: n.forEachChild(visit); return;
      default: return;
    }
  };
  body.forEachChild(visit);
}

function same(a: Node, b: Node): boolean { return a === b || (a.kind === b.kind && a.pos === b.pos && a.end === b.end && a.getSourceFile().fileName === b.getSourceFile().fileName); }
function propertyNameText(n: N | undefined): string | undefined {
  if (!n) return undefined;
  if (n.kind === K.ComputedPropertyName) { const e = n.expression as N; return isStrLike(e) || e?.kind === K.NumericLiteral ? e.text : undefined; }
  return typeof n.text === 'string' ? n.text : undefined;
}
function containingObjectLiteralElement(node: N): N | undefined {
  let el: N | undefined;
  if ((isStrLike(node) || node.kind === K.NumericLiteral) && node.parent?.kind === K.ComputedPropertyName) el = isObjectLiteralElement(node.parent.parent as N) ? (node.parent.parent as N) : undefined;
  else if (isId(node) || isStrLike(node) || node.kind === K.NumericLiteral || node.kind === K.JsxNamespacedName) {
    const p = node.parent as N | undefined;
    el = p && isObjectLiteralElement(p) && (p.parent?.kind === K.ObjectLiteralExpression || p.parent?.kind === K.JsxAttributes) && p.name === node ? p : undefined;
  }
  return el && (el.parent?.kind === K.ObjectLiteralExpression || el.parent?.kind === K.JsxAttributes) ? el : undefined;
}
const isObjectLiteralElement = (n: N | undefined) => !!n && [K.JsxAttribute, K.JsxSpreadAttribute, K.PropertyAssignment, K.ShorthandPropertyAssignment, K.SpreadAssignment, K.MethodDeclaration, K.GetAccessor, K.SetAccessor].includes(n.kind);

/** TS 6 `getDeclarationFromName`, widened the way `isDeclarationOfSymbol` and `isDefinitionForReference` widen it (`default`, `constructor`, a literal
 *  computed property name): the declaration `name` names, if any. */
function declarationFromName(name: N): N | undefined {
  const p = name.parent as N | undefined; if (!p) return undefined;
  if ((isStrLike(name) || name.kind === K.NumericLiteral) && p.kind === K.ComputedPropertyName) return p.parent as N;
  if (isId(name) || isStrLike(name) || name.kind === K.NumericLiteral) {
    if (DECLARATION.has(p.kind)) return p.name === name ? p : undefined;
    if (p.kind === K.QualifiedName) return undefined;
    const b = p.parent as N | undefined; return isBin(b) && assignmentKind(b) !== Assign.None && nameOfDeclaration(b) === name ? b : undefined;
  }
  if (name.kind === K.PrivateIdentifier) return DECLARATION.has(p.kind) && p.name === name ? p : undefined;
  if (name.kind === K.DefaultKeyword) return p;
  if (name.kind === K.ConstructorKeyword && p.kind === K.Constructor) return p.parent as N;
  return undefined;
}
/** TS 6 `isDeclarationOfSymbol`. */
function isDeclarationOf(name: N, decls: N[]): boolean {
  const source = declarationFromName(name); if (!source) return false;
  const cjs = isBin(source) ? (source.left as N) : undefined;
  return decls.some((d) => same(d, source) || (!!cjs && same(d, cjs)));
}
export { SyntaxKind };
