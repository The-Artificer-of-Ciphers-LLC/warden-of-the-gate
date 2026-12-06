import { Store } from './core.cjs';
export class MStore extends Store { get(k) { return k + '!'; } }
export default function main() { return new MStore().get('m'); }
