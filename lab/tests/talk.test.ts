import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { SimulationHost } from '@drusniel/population-simulator';
import { type graphicsObstacle, OBSTACLE, TALK, TALK_CONFIG, talkPerson, TalkStore, type TalkPerson } from '@drusniel/population-simulator/talk';
import { able, fakeCaches, fakeEngines, fakeStorage } from '../../tests/support/talk';
import { Talk } from '../src/talk/Talk';

const person: TalkPerson = { name: 'Mara Voss', date: '1213-06-01' };

async function talkWith({ enabled = true, graphics = able.graphics }: { enabled?: boolean; graphics?: typeof graphicsObstacle } = {}) {
  const store = new TalkStore({ config: TALK_CONFIG, storage: fakeStorage(), caches: fakeCaches(TALK_CONFIG.caches), target: new EventTarget() });
  store.markDownloaded();
  const engines = fakeEngines();
  const talk = new Talk({ store, createEngine: engines.createEngine, support: able, graphics });
  if (enabled) store.setEnabled(true);
  await new Promise((resolve) => setTimeout(resolve));
  return { talk, store, engines };
}

test('it is not offered while it is off or where the browser cannot', async () => {
  for (const wish of [{ enabled: false }, { graphics: async () => OBSTACLE.graphics }]) {
    const { talk, engines } = await talkWith(wish);
    expect(talk.offered).toBe(false);
    talk.begin('a', person);
    expect([talk.with('a'), engines.made.length]).toEqual([null, 0]);
  }
});

test('one conversation at a time, freed when it ends or the setting goes off', async () => {
  const { talk, store, engines } = await talkWith();
  expect(talk.offered).toBe(true);
  talk.begin('a', person);
  await vi.waitFor(() => expect(talk.with('a')?.state).toBe(TALK.ready));
  talk.begin('b', person);
  expect([talk.with('a'), engines.made[0].disposed]).toEqual([null, true]);
  await vi.waitFor(() => expect(talk.with('b')?.state).toBe(TALK.ready));
  store.setEnabled(false);
  expect([talk.with('b'), talk.offered, engines.made[1].disposed]).toEqual([null, false, true]);
});

test('talking leaves the history as it is', async () => {
  const map = readFileSync(new URL('../public/ilondar.map.json', import.meta.url), 'utf8');
  const { talk, engines } = await talkWith();
  const played = async (talks: boolean): Promise<string> => {
    const host = new SimulationHost();
    host.loadWorld(map);
    const { towns } = host.create({ seed: 42 });
    host.step(90);
    for (const { id } of talks ? host.people(towns[0].id).slice(0, 5) : []) {
      talk.begin(id, talkPerson(host.person(id)));
      await vi.waitFor(() => expect(talk.with(id)?.state).toBe(TALK.ready));
      await talk.with(id)?.say('Any news?');
      expect(talk.with(id)?.lines).toHaveLength(2);
    }
    return host.step(90).overview.checksum;
  };
  expect(await played(true)).toBe(await played(false));
  expect(engines.made).toHaveLength(5);
});
