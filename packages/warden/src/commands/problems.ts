import { marksById, problemId, readMarks, readProblems, recordMark } from '../runner/environment-problem.ts';
import { loadConfigs, openStorage, str } from './common.ts';
import type { Ctx, Result } from './common.ts';

/** `warden problems list | judge --id ID --verdict real|not-real` (ADR 0036 d4, PRD section 11 [U]): the `environmentProblem` reports this instance's live sessions made, and the maintainer's judgment of each.
 *  A judgment is a local record beside the reports; it changes nothing Warden does on any item, and the latest one for a report stands. `warden metrics` counts the judgments per kind and per configuration. */
export async function problems(c: Ctx, sub: string): Promise<Result> {
  if (sub !== 'list' && sub !== 'judge') return { code: 2, data: {}, text: 'problems: use `list` or `judge --id ID --verdict real|not-real`' };
  const cfgs = loadConfigs(c); if (!('warden' in cfgs)) return { code: 1, data: { errors: cfgs.errors }, text: 'problems: configuration invalid:\n' + cfgs.errors.join('\n') };
  let st; try { st = openStorage(c, cfgs.warden.repository); } catch (e) { return { code: 1, data: { error: String(e) }, text: `problems: ${(e as Error).message}` }; }
  const all = readProblems(st); const marks = marksById(readMarks(st));
  const rows = all.map((p) => { const id = problemId(p); const m = marks.get(id); return { id, ...p, ...(m?.outage !== undefined ? { countedWithOutage: m.outage } : {}), judged: m?.real === undefined ? null : m.real ? 'real' : 'not-real' }; });
  if (sub === 'list') {
    return { code: 0, data: { reports: rows }, text: rows.length ? rows.map((r) => `${r.id} ${r.at} ${r.task} #${r.item} ${r.kind}${r.configuration ? ` [${r.configuration.model}, effort ${r.configuration.effort ?? 'unset'}]` : ''}: ${r.detail ?? '(detail withheld: it held a secret or credential-like string)'}${'countedWithOutage' in r ? ' (counted with an endpoint outage)' : ''}; ${r.judged === null ? 'not judged' : `judged ${r.judged}`}`).join('\n') : 'problems: no environment problem report recorded' };
  }
  const id = str(c.flags, 'id'); const verdict = str(c.flags, 'verdict');
  if (!id || (verdict !== 'real' && verdict !== 'not-real')) return { code: 2, data: {}, text: 'problems judge: --id ID and --verdict real|not-real are required (ids are listed by `warden problems list`)' };
  if (!rows.some((r) => r.id === id)) return { code: 1, data: { id }, text: `problems judge: no recorded report has the id ${id}` };
  const mark = { at: new Date(c.now()).toISOString(), id, real: verdict === 'real' }; recordMark(st, mark);
  return { code: 0, data: { judged: mark }, text: `problems: report ${id} judged ${verdict}` };
}
