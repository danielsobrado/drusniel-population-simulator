/** Stand-ins for a browser's stores and for the model, whose answers the test gives. */
import type { TalkEngine } from '../../src/library/talk';

export function fakeStorage() {
  const kept = new Map<string, string>();
  return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
}

export function fakeCaches(names: readonly string[] = []) {
  const kept = new Set(names);
  return { kept, has: async (name: string) => kept.has(name), delete: async (name: string) => kept.delete(name) };
}

export interface FakeEngine extends TalkEngine {
  disposed: boolean;
  readonly requests: Parameters<TalkEngine['reply']>[0][];
}

export function fakeEngines({ load = async () => undefined, reply = async () => ({ text: 'Good day.', cutOff: false }) }: Partial<Pick<TalkEngine, 'load' | 'reply'>> = {}) {
  const made: FakeEngine[] = [];
  const createEngine = (): TalkEngine => {
    const engine: FakeEngine = {
      disposed: false, requests: [], load,
      reply: (request, onText) => { engine.requests.push(request); return reply(request, onText); },
      dispose: () => { engine.disposed = true; }
    };
    made.push(engine);
    return engine;
  };
  return { made, createEngine };
}

export const able = { graphics: async () => null, space: async () => null };
export const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
