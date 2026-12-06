import { BaseRepo, Repo, useRepo } from '../../../shared/contract.ts';
export class MemRepo extends BaseRepo { get(id: string) { return id; } }
export const bRepo: Repo = { get: () => 'b', put() {} };
export const used = useRepo(new MemRepo());
