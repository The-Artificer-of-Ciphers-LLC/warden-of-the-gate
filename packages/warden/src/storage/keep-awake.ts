import { spawn as nodeSpawn } from 'node:child_process';

/** W-15 (issue 76; PRD section 9 [R]): "Keep the host awake during a scan where the OS allows it."
 *  macOS: `/usr/bin/caffeinate -i -w <pid>` holds a "prevent idle system sleep" assertion until this process exits or `release` ends it. It does not stop a sleep the user asks for
 *  (closing the lid, the Sleep menu item); that is as far as the OS allows. No other platform is handled: there the state is `unsupported`, and the scan runs as before.
 *  A failure to start it never fails the scan: it is reported as `failed` with the reason. */
export interface KeepAwake { state: 'on' | 'unsupported' | 'failed'; /** The command holding the host awake, when `on`. */ via?: string; reason?: string; release(): void }
export interface AwakeChild { pid?: number; kill(): boolean; on(event: 'error', listener: (e: Error) => void): unknown; unref?(): void }
export const CAFFEINATE = '/usr/bin/caffeinate';

export function keepAwake(o: { platform?: string; pid?: number; spawn?: (cmd: string, args: string[]) => AwakeChild } = {}): KeepAwake {
  const platform = o.platform ?? process.platform; const pid = o.pid ?? process.pid;
  if (platform !== 'darwin') return { state: 'unsupported', reason: `no keep-awake is implemented for ${platform}`, release: () => {} };
  const args = ['-i', '-w', String(pid)];
  const out: KeepAwake = { state: 'on', via: `${CAFFEINATE} ${args.join(' ')}`, release: () => {} };
  try {
    const real = (cmd: string, a: string[]): AwakeChild => { const ch = nodeSpawn(cmd, a, { stdio: 'ignore' }); return { pid: ch.pid, kill: () => ch.kill(), on: (_ev, l) => ch.on('error', l), unref: () => ch.unref() }; };
    const child = (o.spawn ?? real)(CAFFEINATE, args);
    child.on('error', (e) => { out.state = 'failed'; out.reason = e.message; delete out.via; });   // e.g. the binary is missing: reported, never thrown
    child.unref?.();
    let done = false; out.release = () => { if (done) return; done = true; try { child.kill(); } catch { /* already gone */ } };
  } catch (e) { return { state: 'failed', reason: String((e as Error).message ?? e), release: () => {} }; }
  return out;
}
