import { digest } from '../util.ts';

/** ADR 0030 d1 (Proposed), PRD [M] step 1: the tool surface a session had is part of the configuration. This is the descriptor: the allowed tool names (sorted, deduplicated: the surface is a set) and, for each
 *  MCP server, its name, exact version and a digest of the tool list it reported. Today every server list is empty: no MCP server is adopted. The digest is what the configuration key carries. */
export interface McpServerEntry { name: string; version: string; toolsDigest: string }
export interface SurfaceRecord { tools: string[]; servers: McpServerEntry[]; digest: string }
/** What a runner's preflight observed the live session listing, when it can. Absent fields mean "not observed", never "empty". */
export interface LiveSurface { tools?: string[]; servers?: McpServerEntry[] }

const byName = <T extends { name: string }>(a: T, b: T) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
export function recordSurface(allow: readonly string[], servers: readonly McpServerEntry[] = []): SurfaceRecord {
  const tools = [...new Set(allow)].sort(); const sv = servers.map((s) => ({ name: s.name, version: s.version, toolsDigest: s.toolsDigest })).sort(byName);
  return { tools, servers: sv, digest: digest({ tools, servers: sv }) };
}

/** Fails closed: every live tool or server must be on the recorded surface, a server's version and tool-list digest must be the recorded ones. A live surface that was not reported yields no problem (unknown, not guessed). */
export function surfaceProblems(rec: SurfaceRecord, live?: LiveSurface): string[] {
  const out: string[] = []; if (!live) return out;
  for (const t of live.tools ?? []) if (!rec.tools.includes(t)) out.push(`tool "${t}" is not on the recorded surface`);
  for (const s of live.servers ?? []) {
    const r = rec.servers.find((x) => x.name === s.name);
    if (!r) out.push(`server "${s.name}" is not on the recorded surface`);
    else { if (r.version !== s.version) out.push(`server "${s.name}" version ${s.version} is not the recorded ${r.version}`); if (r.toolsDigest !== s.toolsDigest) out.push(`server "${s.name}" tool list differs from the recorded one`); }
  }
  return out;
}

/** Validates a surface arriving in a payload: bounded plain names, and the digest must be the one the content hashes to. Anything else is null. */
export function cleanSurface(x: unknown): SurfaceRecord | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null; const p = x as Record<string, unknown>;
  const word = (v: unknown, n: number): v is string => typeof v === 'string' && /^[A-Za-z0-9._:@/+-]+$/.test(v) && v.length <= n;
  const hex = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  if (!Array.isArray(p.tools) || p.tools.length > 100 || !p.tools.every((t) => word(t, 80)) || !Array.isArray(p.servers) || p.servers.length > 20 || !hex(p.digest)) return null;
  const servers: McpServerEntry[] = [];
  for (const s of p.servers) { if (!s || typeof s !== 'object') return null; const e = s as Record<string, unknown>; if (!word(e.name, 80) || !word(e.version, 80) || !hex(e.toolsDigest)) return null; servers.push({ name: e.name, version: e.version, toolsDigest: e.toolsDigest }); }
  const rec = recordSurface(p.tools as string[], servers);
  return rec.digest === p.digest && JSON.stringify(rec.tools) === JSON.stringify(p.tools) ? rec : null;
}
