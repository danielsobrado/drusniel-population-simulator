import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { connectSimulation } from '../src/library/worker/client';
import { SimulationHost } from '../src/library/worker/host';
import type { Request } from '../src/library/worker/protocol';

const map = readFileSync(new URL('../lab/public/ilondar.map.json', import.meta.url), 'utf8');

/** A worker that runs here, with every message copied as a real one would. */
function fakeWorker(host: SimulationHost): Worker {
  const worker = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    terminate: () => undefined,
    postMessage({ id, method, args }: Request) {
      let data: unknown;
      try {
        data = { id, result: structuredClone((host[method] as (...a: unknown[]) => unknown).apply(host, structuredClone([...args]) as unknown[])) };
      } catch (error) {
        data = { id, error: { code: 'failed', message: (error as Error).message } };
      }
      queueMicrotask(() => worker.onmessage?.({ data }));
    }
  };
  return worker as unknown as Worker;
}

test('a page can follow a simulation through a worker', async () => {
  const sim = connectSimulation(fakeWorker(new SimulationHost()));
  await expect(sim.overview()).rejects.toThrow('Create or load');
  const world = await sim.loadWorld(map, { mapId: 'ilondar-2026', name: 'Ilondar' });
  expect(world.settlements.length).toBeGreaterThan(500);
  await sim.create({ seed: 4, name: 'Trial', changes: { 'simulation.plots.hatchPerMonth': 0.3 } });
  await sim.keep('before');
  const { frames, overview } = await sim.step(360);
  expect(frames.filter((f) => f.monthClose)).toHaveLength(12);
  expect(overview.date.label).toBe('1213-01-01');

  const town = await sim.town(overview.towns[0].id);
  expect(town.people.length).toBeGreaterThan(10);
  const person = await sim.person(town.people[0].id);
  expect(person.told.self).toContain(person.row.name);
  expect(await sim.ask(person.row.id, 'Hello')).toContain(person.row.name);

  const plots = await sim.plots();
  expect(plots.length).toBeGreaterThan(0);
  expect((await sim.plot(plots[0].plot.id)).events[0].event.kind).toBe('plot-hatched');
  const [rumour] = await sim.rumours();
  expect((await sim.event(rumour.event.id)).event.id).toBe(rumour.event.id);
  expect((await sim.years())[0].year).toBe(1212);

  await sim.intervene({ kind: 'granary-loss', settlementId: overview.towns[0].id, share: 1 });
  const comparison = await sim.compareWith(0, { sameDay: true });
  expect(comparison.dates.same).toBe(true);
  expect(comparison.history.notableB.at(-1)?.kind).toBe('granary-loss');
  expect(await sim.verify()).toEqual(expect.objectContaining({ same: true, problems: [] }));

  const { index, files } = await sim.exportGame();
  expect(index.schema).toBe('drusniel-world-sim-game-export');
  expect(Object.keys(files)).toHaveLength(3);
  expect((await sim.goBack(0)).date.day).toBe(0);
  await sim.load(await sim.save());
  sim.dispose();
});

test('a game can tell it whom the player has slain and met', () => {
  const host = new SimulationHost();
  host.loadWorld(map, { mapId: 'ilondar-2026', name: 'Ilondar' });
  expect(host.create({ id: 'world-below', seed: 1212 }).id).toBe('world-below');
  host.foundCamps();
  const living = host.people().filter(({ alive }) => alive);
  const [met] = living.map(({ id }) => id);
  const slain = living.find(({ id, role }) => role === 'outlaw' && id !== met)?.id as string;
  expect(host.meet([met]).map(({ participants: [{ personId }] }) => personId)).toEqual([met]);
  expect(host.meet([met])).toEqual([]);
  const { events } = host.outlaws({ slain: [slain], evidence: [{ person: slain, trace: 1 }] });
  expect(events.some(({ participants }) => participants.some(({ personId }) => personId === slain))).toBe(true);

  const again = new SimulationHost();
  again.loadWorld(map, { mapId: 'ilondar-2026', name: 'Ilondar' });
  expect(again.load(structuredClone(host.save())).id).toBe('world-below');
  again.step(30);
  expect(again.person(slain).row.alive).toBe(false);
  expect(again.meet([met])).toEqual([]);
});
