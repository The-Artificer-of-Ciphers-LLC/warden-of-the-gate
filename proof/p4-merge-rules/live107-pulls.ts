import { execFileSync } from 'node:child_process';
import { HttpStore } from '../../packages/warden/src/github/http.ts';
import { readBranchRules } from '../../packages/warden/src/merge/gates.ts';
const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
const repo = 'The-Artificer-of-Ciphers-LLC/warden-p0-sandbox';
const s = new HttpStore(repo, { token: async () => token } as any, { operation: 'read', repository: repo, permissions: {} } as any, 'verify');
for (const n of process.argv.slice(2).map(Number)) {
  const p: any = await s.getPull(n);
  console.log(`PR ${n} base=${p.base.slice(0,8)} behindBase=${p.behindBase} checks=${JSON.stringify(p.checks)} statusesError=${p.statusesError}`);
  console.log(`  branchProtection=${JSON.stringify(p.branchProtection).slice(0,300)}`);
  console.log(`  branchRules=${JSON.stringify(p.branchRules).slice(0,300)}`);
  try { const r = readBranchRules(p, { approvals: [] } as any); console.log('  readBranchRules=' + JSON.stringify({ a: r?.requiredApprovals, c: r?.requiredChecks, strict: r?.strictUpToDate })); } catch (e) { console.log('  throws', String(e)); }
}
