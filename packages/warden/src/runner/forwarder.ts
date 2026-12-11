import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { Endpoint } from '../config/endpoints.ts';
import { ANTHROPIC_VERSION } from './conformance.ts';
import { ENVIRONMENT_PROBLEM_KINDS, tallyProblems } from './environment-problem.ts';
import type { EnvironmentProblemKind } from './environment-problem.ts';

/** W-67 (#312), owner decision D9 2026-12-09 ("Loopback forwarder"): how a contained session reaches an endpoint that is not a bare loopback server. The session's sandbox allows one loopback port
 *  (the Seatbelt single-port rule, runner/opencode.ts `allowTcp`), so Warden listens on a loopback port of its own, outside the sandbox, and passes each request on to ONE registered endpoint:
 *  the exact scheme, host and port of its base URL, and only paths under the base URL's path. The endpoint's key is read from the environment by the caller and added here, so it never enters
 *  the session's config, environment or sandbox; whatever credential header the session sent is dropped. A redirect is not followed (it could leave the registered host). There is no second
 *  endpoint and no retry: a request that cannot be passed on gets a 502 and is counted (MC-8: no fallback). No timeout is set here; the session's own budgets and the caller's signal end a
 *  request that hangs (2026-11-29 limits ruling). */
export interface ForwarderStats { /** Requests passed on to the endpoint. */ requests: number; /** Requests that could not be passed on, or whose answer broke off: the endpoint was unreachable or answered with a redirect. */ failures: number; /** Requests for a path outside the endpoint's base path; never sent anywhere. */ refused: number; /** Why the last failure happened; never a header value or a body. */ lastFailure?: string }
export interface Forwarder { /** What the session is configured with: the loopback origin plus the endpoint's own base path. */ baseURL: string; port: number; stats(): ForwarderStats; stop(): Promise<void> }
export interface ForwarderOptions { /** The registered endpoint's base URL. */ upstream: string; apiStyle: Endpoint['apiStyle']; /** The endpoint's key, already read from the environment variable the entry names. */ key?: string; /** Tests inject one. */ fetch?: typeof fetch }

/** Headers that belong to one connection, plus the ones this forwarder sets itself. The session's own credential headers are in the list: its key is a placeholder and must not reach the endpoint. */
const DROP_REQUEST = new Set(['host', 'connection', 'keep-alive', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length', 'authorization', 'x-api-key']);
/** `fetch` has already decoded the body, so the encoding and length the endpoint named no longer describe it. */
const DROP_RESPONSE = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-encoding', 'content-length']);

/** The headers the endpoint receives: the session's, minus connection and credential headers, plus the key in the header its API style reads and, for Messages, the ruled `anthropic-version` (MC-6). */
export function forwardHeaders(incoming: http.IncomingHttpHeaders, o: Pick<ForwarderOptions, 'apiStyle' | 'key'>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(incoming)) { if (v === undefined || DROP_REQUEST.has(k.toLowerCase())) continue; out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v; }
  if (o.apiStyle === 'anthropic-messages') { out['anthropic-version'] = ANTHROPIC_VERSION; if (o.key) out['x-api-key'] = o.key; }
  else if (o.key) out.authorization = `Bearer ${o.key}`;
  return out;
}

export async function startForwarder(o: ForwarderOptions): Promise<Forwarder> {
  const up = new URL(o.upstream); const basePath = up.pathname.replace(/\/+$/, ''); const doFetch = o.fetch ?? globalThis.fetch;
  const stats: ForwarderStats = { requests: 0, failures: 0, refused: 0 };
  const say = (res: http.ServerResponse, status: number, message: string) => { if (res.headersSent) { res.destroy(); return; } res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { type: 'warden_forwarder', message } })); };
  const failed = (res: http.ServerResponse, why: string) => { stats.failures++; stats.lastFailure = why; say(res, 502, `the Warden forwarder could not pass this request to the registered endpoint: ${why}`); };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c)); req.on('error', () => res.destroy());
    req.on('end', () => { void (async () => {
      const url = req.url ?? ''; const pathOnly = url.split('?')[0];
      if (!url.startsWith('/') || !(pathOnly === basePath || pathOnly.startsWith(`${basePath}/`))) { stats.refused++; say(res, 404, 'this path is outside the registered endpoint'); return; }
      stats.requests++; const ac = new AbortController(); res.on('close', () => { if (!res.writableFinished) ac.abort(); });
      const method = req.method ?? 'GET'; const body = method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks);
      let r: Response;
      try { r = await doFetch(up.origin + url, { method, headers: forwardHeaders(req.headers, o), body, redirect: 'manual', signal: ac.signal }); }
      catch (e) { if (!ac.signal.aborted) failed(res, `the endpoint could not be reached (${(e as Error).name})`); return; }
      if (r.status >= 300 && r.status < 400) { await r.body?.cancel().catch(() => undefined); failed(res, `the endpoint answered with a redirect (status ${r.status}), which is not followed`); return; }
      const headers: Record<string, string> = {}; r.headers.forEach((v, k) => { if (!DROP_RESPONSE.has(k.toLowerCase())) headers[k] = v; });
      res.writeHead(r.status, headers);
      if (!r.body) { res.end(); return; }
      const stream = Readable.fromWeb(r.body as WebReadableStream);
      stream.on('error', (e) => { if (!ac.signal.aborted) { stats.failures++; stats.lastFailure = `the endpoint's answer broke off (${(e as Error).name})`; } res.destroy(); });
      stream.pipe(res);
    })(); });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve()); });
  const port = (server.address() as AddressInfo).port;
  return { baseURL: `http://127.0.0.1:${port}${basePath}`, port, stats: () => ({ ...stats }),
    stop: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }) };
}

/** Does a session on this endpoint go through the forwarder? Yes when the endpoint is not a loopback server, yes when it has a key (the key stays outside the sandbox), and always for Messages:
 *  OpenCode 2.4.1 sends its own `anthropic-version` (2023-06-01, seen live 2026-12-09), and the forwarder is where the ruled one is set (MC-6, W-9). An OpenAI-style loopback server with no key is reached directly, as before. */
export const needsForwarder = (baseUrlIsLoopback: boolean, key: string | undefined, apiStyle: Endpoint['apiStyle']): boolean => !baseUrlIsLoopback || key !== undefined || apiStyle === 'anthropic-messages';

/** What the forwarders could not pass on, for a report; undefined when every request went through. */
export function outageOf(forwarders: readonly Forwarder[]): { failures: number; requests: number; reason: string } | undefined {
  const all = forwarders.map((f) => f.stats()); const failures = all.reduce((n, x) => n + x.failures, 0); if (!failures) return undefined;
  return { failures, requests: all.reduce((n, x) => n + x.requests, 0), reason: all.map((x) => x.lastFailure).filter(Boolean).pop() ?? 'unknown' };
}
/** ADR 0036 d4: `reports` are the `tool-failure` and `environment` reports the run's sessions made (`splitByOutage`); on a run with an outage they are counted here.
 *  A command's result with what its forwarders could not pass on: an endpoint that stopped answering during the run is an outage of the endpoint (MC-8, PRD §9 [R]), and the run report says so
 *  with the count and the reason. Untouched when every request went through; the exit code is never changed here. */
export function withOutageReport<R extends { code: number; data: Record<string, unknown>; text: string }>(r: R, forwarders: readonly Forwarder[], reports: ReadonlyArray<{ kind: EnvironmentProblemKind; detail: string | null }> = []): R {
  const o = outageOf(forwarders); if (!o) return r; const { failures, requests, reason } = o; const t = reports.length ? tallyProblems(reports) : undefined;
  return { ...r, data: { ...r.data, endpointOutage: t ? { ...o, environmentReports: { total: t.total, byKind: t.byKind } } : o }, text: `${r.text}\nendpoint outage: ${failures} of ${requests} request(s) could not be passed to the registered endpoint (${reason}); there is no fallback to another endpoint or model${t ? `\n  ${t.total} environment report(s) from this run's sessions counted with the outage, not as a separate problem: ${ENVIRONMENT_PROBLEM_KINDS.filter((k) => t.byKind[k]).map((k) => `${k} ${t.byKind[k]}`).join(', ')}` : ''}` };
}
