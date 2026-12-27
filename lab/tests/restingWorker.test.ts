import { expect, test, vi } from 'vitest';
import { restingWorker } from '../src/scene/restingWorker';

class Fake {
  public onmessage: ((event: MessageEvent) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;
  public readonly got: unknown[] = [];
  public gone = false;
  public postMessage(message: unknown): void { this.got.push(message); }
  public terminate(): void { this.gone = true; }
  public answer(data: unknown): void { this.onmessage?.(new MessageEvent('message', { data })); }
}

test('a worker is hired for a job, stays while answers are due, and goes when idle', () => {
  vi.useFakeTimers();
  const hired: Fake[] = [];
  const worker = restingWorker(() => { hired.push(new Fake()); return hired.at(-1) as unknown as Worker; }, 100);
  const heard: unknown[] = [];
  worker.onmessage = ({ data }) => heard.push(data);
  worker.addEventListener('message', ({ data }) => heard.push(data));
  expect(hired).toHaveLength(0);
  worker.postMessage(1);
  worker.postMessage(2);
  hired[0].answer('a');
  vi.advanceTimersByTime(1000);
  expect(hired[0].gone).toBe(false);
  hired[0].answer('b');
  vi.advanceTimersByTime(60);
  worker.postMessage(3);
  vi.advanceTimersByTime(1000);
  expect(hired[0].gone).toBe(false);
  hired[0].answer('c');
  vi.advanceTimersByTime(101);
  expect(hired[0].gone).toBe(true);
  expect(heard).toEqual(['a', 'a', 'b', 'b', 'c', 'c']);
  worker.postMessage(4);
  expect(hired).toHaveLength(2);
  expect(hired[1].got).toEqual([4]);
  worker.terminate();
  expect(hired[1].gone).toBe(true);
  worker.postMessage(5);
  expect(hired).toHaveLength(2);
  vi.useRealTimers();
});

test('a failure is told, and the next job finds a new worker', () => {
  const hired: Fake[] = [];
  const worker = restingWorker(() => { hired.push(new Fake()); return hired.at(-1) as unknown as Worker; });
  const failures: string[] = [];
  worker.onerror = (event) => failures.push((event as ErrorEvent).message);
  worker.postMessage(1);
  hired[0].onerror?.({ message: 'broken', preventDefault: () => undefined } as ErrorEvent);
  expect(failures).toEqual(['broken']);
  expect(hired[0].gone).toBe(true);
  worker.postMessage(2);
  expect(hired).toHaveLength(2);
  worker.terminate();
});
