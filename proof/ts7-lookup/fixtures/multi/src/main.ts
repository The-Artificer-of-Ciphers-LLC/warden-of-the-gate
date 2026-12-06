import { FileRepo, OtherRepo } from '../packages/a/src/a.ts';
import { Repo, defaultRepo, useRepo } from '../shared/contract.ts';
import { orphan } from '../orphan/y.ts';
export const r: Repo = new FileRepo();
export const r2 = useRepo(new OtherRepo());
export const r3 = { get: (id: string) => id, put() {} } satisfies Repo;
export const o = orphan(defaultRepo);
