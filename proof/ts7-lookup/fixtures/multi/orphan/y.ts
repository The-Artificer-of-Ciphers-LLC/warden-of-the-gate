import { Repo, BaseRepo } from '../shared/contract.ts';
export class OrphanRepo extends BaseRepo { get(id: string) { return id; } }
export function orphan(r: Repo) { return new OrphanRepo().get('x') + r.get('y'); }
