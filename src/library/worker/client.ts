import { SimulatorError } from '../errors';
import type { SimulationHost } from './host';
import type { HostMethod, Request, Response } from './protocol';

/** The calls of the host, each answered later. */
export type RemoteSimulation = {
  readonly [K in HostMethod]: SimulationHost[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never;
} & { readonly dispose: () => void };

/** Asks a simulation that runs in a worker. Calls are answered in the order they are made. */
export function connectSimulation(worker: Worker): RemoteSimulation {
  const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>();
  let next = 0;
  const fail = (error: Error): void => {
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  };
  worker.onmessage = ({ data }: MessageEvent<Response>) => {
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if ('error' in data) call?.reject(new SimulatorError(data.error.code, data.error.message));
    else call?.resolve(data.result);
  };
  worker.onerror = (event) => fail(new SimulatorError('worker_failed', event.message || 'The simulation worker failed to start'));
  const call = (method: HostMethod) => (...args: unknown[]): Promise<unknown> => new Promise((resolve, reject) => {
    next += 1;
    waiting.set(next, { resolve, reject });
    worker.postMessage({ id: next, method, args } satisfies Request);
  });
  const dispose = (): void => {
    worker.terminate();
    fail(new SimulatorError('disposed', 'The simulation was closed'));
  };
  return new Proxy({} as RemoteSimulation, {
    // Not a promise itself, whatever awaits it.
    get: (_, name) => (name === 'dispose' ? dispose : name === 'then' ? undefined : call(name as HostMethod))
  });
}
