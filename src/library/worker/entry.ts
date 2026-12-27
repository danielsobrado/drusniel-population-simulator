/** The worker of the library: one simulation, asked by messages. */
import { SimulatorError } from '../errors';
import { SimulationHost } from './host';
import type { Request, Response } from './protocol';

const host = new SimulationHost();
const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<Request>) => void) | null; postMessage(message: Response): void };

scope.onmessage = ({ data: { id, method, args } }) => {
  try {
    const call = host[method] as (...values: unknown[]) => unknown;
    scope.postMessage({ id, result: call.apply(host, [...args]) });
  } catch (error) {
    scope.postMessage({ id, error: { code: error instanceof SimulatorError ? error.code : 'failed', message: (error as Error).message } });
  }
};
