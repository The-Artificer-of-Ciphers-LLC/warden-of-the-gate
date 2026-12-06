export interface Repo { get(id: string): string; put(id: string, v: string): void }
export abstract class BaseRepo implements Repo { abstract get(id: string): string; put(id: string, v: string) { void id; void v; } }
export const defaultRepo: Repo = { get: (id) => id, put() {} };
export function useRepo(r: Repo) { r.put('k', r.get('k')); return r; }
