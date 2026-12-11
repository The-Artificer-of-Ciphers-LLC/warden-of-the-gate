import type { Comment, Store } from './store.ts';
import { LEDGER_MARK, RECEIPT_MARK } from '../writer/protocol.ts';

/** W-13 (issue 74; PRD section 4 [R]): "Trust a ledger comment only when its author is the configured App's numeric ID; a look-alike comment from anyone else is ignored and reported."
 *  A ledger or receipt comment is the writer's word. Anyone who can comment can post text that starts with the same marker, so the marker proves nothing; the author's numeric id does.
 *  The check sits on the store, in the one place every read goes through: a look-alike never reaches the writer, a scan, the status report or a card. */
export interface Lookalike { issue: number; commentId: number; mark: 'ledger' | 'receipt'; author: string; authorId?: number }

const markOf = (c: Comment): Lookalike['mark'] | null => (c.body.startsWith(LEDGER_MARK) ? 'ledger' : c.body.startsWith(RECEIPT_MARK) ? 'receipt' : null);

/** Split comments into those to keep and the look-alikes: ledger or receipt comments whose author's numeric id is not one of `ids`. A comment with no numeric id is a look-alike (fail closed). */
export function splitLookalikes(issue: number, comments: readonly Comment[], ids: ReadonlySet<number>): { kept: Comment[]; lookalikes: Lookalike[] } {
  const kept: Comment[] = []; const lookalikes: Lookalike[] = [];
  for (const c of comments) {
    const mark = markOf(c);
    if (mark && (c.authorId === undefined || !ids.has(c.authorId))) lookalikes.push({ issue, commentId: c.id, mark, author: c.author, ...(c.authorId === undefined ? {} : { authorId: c.authorId }) });
    else kept.push(c);
  }
  return { kept, lookalikes };
}

/** The same store, whose `listComments` leaves out look-alike ledger and receipt comments and hands each to `report` (once per comment for this store). Everything else passes straight through. */
export function pinLedgerAuthors<S extends Store>(store: S, ids: readonly number[], report: (l: Lookalike) => void): S {
  const allowed = new Set(ids); const seen = new Set<number>();
  const listComments = async (issue: number): Promise<Comment[]> => {
    const { kept, lookalikes } = splitLookalikes(issue, await store.listComments(issue), allowed);
    for (const l of lookalikes) if (!seen.has(l.commentId)) { seen.add(l.commentId); report(l); }
    return kept;
  };
  return new Proxy(store, { get(target, key) { if (key === 'listComments') return listComments; const v = Reflect.get(target, key, target); return typeof v === 'function' ? v.bind(target) : v; } });
}
