export interface Shape { area(): number; name: string; scale?(k: number): void }
export interface Disposer { dispose(): void }
export declare class Base { run(): void; val: number }
export type Handler = { handle(x: string): number };
