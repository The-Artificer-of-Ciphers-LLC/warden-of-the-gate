import { MemRepo, bRepo } from '../../b/src/b.ts';
import { Repo, BaseRepo } from '../../../shared/contract.ts';
export class FileRepo extends MemRepo { override get(id: string) { return 'f' + id; } }
export class OtherRepo implements Repo { get(id: string) { return id; } put() {} }
export const aRepo = new FileRepo();
export const both = [bRepo, aRepo];
export class A2 extends BaseRepo { get() { return 'a2'; } }
