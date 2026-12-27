import type { SimulationHost } from './host';

export type HostMethod = { [K in keyof SimulationHost]: SimulationHost[K] extends (...args: never[]) => unknown ? K : never }[keyof SimulationHost];

export interface Request {
  readonly id: number;
  readonly method: HostMethod;
  readonly args: readonly unknown[];
}

export type Response =
  | { readonly id: number; readonly result: unknown }
  | { readonly id: number; readonly error: { readonly code: string; readonly message: string } };
