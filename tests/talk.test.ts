import { readFileSync } from 'node:fs';
import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { SimulationHost } from '../src/library';
import {
  createTalkEngine, graphicsObstacle, OBSTACLE, settingWords, spaceObstacle, TALK, TALK_CONFIG as config, talkMessages, talkNotice, talkPerson, TalkSession, TalkStore, tidyReply, type TalkPerson
} from '../src/library/talk';
import { able, fakeCaches, fakeEngines, fakeStorage, never } from './support/talk';

const person: TalkPerson = {
  name: 'Quavrae Tlauvaneth', age: 54, sex: 'female', ancestry: 'darkElf', town: 'Vhaltha', profession: 'weaver', role: 'worker', workplace: 'The Loom', mood: 'settled',
  household: [{ name: 'Kavantryn Tlauvaneth', age: 59 }, { name: 'Ilvra Tlauvaneth' }], hooks: ['Worried about the road'], introduction: 'I am Quavrae.', greeting: '', regard: 'grudge', date: '1213-06-01'
};
const storeOf = ({ storage = fakeStorage(), caches = fakeCaches() } = {}) => ({ storage, caches, store: new TalkStore({ config, storage, caches, target: new EventTarget() }) });
const downloaded = () => {
  const kept = storeOf({ caches: fakeCaches(config.caches) });
  kept.store.markDownloaded();
  return kept;
};
function sessionOf({ store = downloaded().store, engines = fakeEngines(), support = able as ConstructorParameters<typeof TalkSession>[0]['support'], settings = config } = {}) {
  const states: string[] = [];
  return { states, engines, session: new TalkSession({ person, config: settings, store, support, createEngine: engines.createEngine, onChange: ({ state }) => states.push(state) }) };
}

describe('what the model is told', () => {
  test('it is one the library offers, with the figures that are shown', () => {
    const record = prebuiltAppConfig.model_list.find((m) => m.model_id === config.model.id);
    expect(Math.round(record?.vram_required_MB ?? 0)).toBe(config.model.memoryMB);
    expect(config.model.features).toEqual(expect.arrayContaining(record?.required_features ?? []));
  });

  test('the facts of the person, the rules and what was said', () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: `said ${i}` }));
    const messages = talkMessages({ person, history, said: 'Who are you?', config });
    const [{ role, content }] = messages;
    expect(role).toBe('system');
    for (const fact of ['Quavrae Tlauvaneth', '54 years old', 'dark elf', 'Vhaltha', '1213-06-01', 'Kavantryn Tlauvaneth (59), Ilvra Tlauvaneth.', 'Worried about the road', config.prompt.regard.grudge, ...config.prompt.rules]) expect(content).toContain(fact);
    expect(messages).toHaveLength(config.conversation.history + 2);
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'Who are you?' });
    const [bare] = talkMessages({ person: { name: 'Ana Vale', date: '1212-01-01' }, history: [], said: 'Hello', config });
    for (const text of [content, bare.content]) expect(text).not.toMatch(/undefined|null|\{\w+\}/);
  });

  describe('of people who plot', () => {
    const host = new SimulationHost();
    beforeAll(() => {
      host.loadWorld(readFileSync(new URL('../lab/public/ilondar.map.json', import.meta.url), 'utf8'));
      host.create({ seed: 11, changes: { 'simulation.plots.hatchPerMonth': 0.16 } });
      host.step(840);
    });

    test('nothing of their plots or what they would not tell', () => {
      const secretive = host.plots().flatMap((p) => p.members.filter((m) => m.alive).map((m) => m.id));
      expect(new Set(secretive).size).toBeGreaterThan(3);
      let inRecord = 0;
      for (const id of new Set(secretive)) {
        const view = host.person(id);
        const secrets = [
          ...view.plots.flatMap((p) => [p.label, p.plot.aim, ...host.plot(p.plot.id).events.map((e) => e.event.summary)]),
          ...view.context.milestones.filter((m) => m.kind.startsWith('plot')).map((m) => m.summary),
          ...view.context.knowledge.filter((k) => !k.wouldTell).map((k) => k.event)
        ];
        inRecord += view.context.milestones.filter((m) => m.kind.startsWith('plot')).length;
        const [{ content }] = talkMessages({ person: talkPerson(view), history: [], said: 'Any plans?', config });
        expect(content).toContain(view.context.identity.name);
        expect(content).not.toMatch(/undefined|null|\{\w+\}/);
        for (const secret of secrets) expect(content).not.toContain(secret);
      }
      expect(inRecord).toBeGreaterThan(0);
    });

    test('even where a record is passed on whole', () => {
      const view = host.person(host.plots()[0].members[0].id);
      const plain = talkPerson(view);
      const whole = { ...view, ...view.context, ...plain } as TalkPerson;
      expect(talkMessages({ person: whole, history: [], said: 'Any plans?', config })).toEqual(talkMessages({ person: plain, history: [], said: 'Any plans?', config }));
    });
  });
});

test('an answer is without its thinking and ends at a whole sentence', () => {
  expect(tidyReply('<think>\n\n</think>\n\n Good day. ')).toBe('Good day.');
  expect(tidyReply('<think>still at it')).toBe('');
  expect(tidyReply('I mend nets. The sea is', { cutOff: true })).toBe('I mend nets.');
  expect(tidyReply('I mend “old nets.” And', { cutOff: true })).toBe('I mend “old nets.”');
  expect(tidyReply('The sea is', { cutOff: true })).toBe('The sea is…');
});

test('what is told of a conversation is whole in every state', () => {
  const base = { obstacle: null, progress: 0.42, loaded: false };
  const told = [
    ...[TALK.checking, TALK.consent, TALK.loading, TALK.failed].map((state) => talkNotice({ ...base, state }, config)),
    talkNotice({ ...base, state: TALK.failed, loaded: true }, config),
    ...Object.values(OBSTACLE).map((obstacle) => talkNotice({ ...base, state: TALK.unavailable, obstacle }, config)),
    settingWords(config).about
  ];
  expect(new Set(told).size).toBe(told.length);
  for (const text of told) expect(text).not.toMatch(/undefined|\{\w+\}|^$/);
  expect(told[1]).toContain('about 1 GB from Hugging Face');
  expect(told[2]).toContain('42%');
  expect(talkNotice({ ...base, state: TALK.ready }, config)).toBe('');
});

describe('a conversation', () => {
  test('downloads nothing before somebody agrees, and once here loads without asking', async () => {
    const { store, caches } = storeOf();
    const { session, engines } = sessionOf({ store });
    await session.start();
    expect(session.state).toBe(TALK.consent);
    await session.say('Hello');
    expect(engines.made).toHaveLength(0);
    await session.agree();
    expect([session.state, engines.made.length]).toEqual([TALK.ready, 1]);
    for (const name of config.caches) caches.kept.add(name);
    const again = sessionOf({ store });
    await again.session.start();
    expect(again.session.state).toBe(TALK.ready);
    expect(again.states).not.toContain(TALK.consent);
    caches.kept.clear();
    const cleared = sessionOf({ store });
    await cleared.session.start();
    expect(cleared.session.state).toBe(TALK.consent);
  });

  test('is not to be had where the browser or graphics card cannot', async () => {
    for (const obstacle of Object.values(OBSTACLE)) {
      const { session, engines } = sessionOf({ store: storeOf().store, support: { ...able, [obstacle]: async () => obstacle } });
      await session.start();
      await session.agree();
      expect([session.state, session.obstacle, engines.made.length]).toEqual([TALK.unavailable, obstacle, 0]);
    }
    const adapter = (features: readonly string[] | null) => ({ requestAdapter: async () => features && { features: new Set(features) } });
    expect(await graphicsObstacle(config.model, adapter(config.model.features))).toBeNull();
    for (const gpu of [undefined, adapter(null), adapter([]), { requestAdapter: async () => { throw new Error('lost'); } }]) expect(await graphicsObstacle(config.model, gpu)).toBe(OBSTACLE.graphics);
    expect(await spaceObstacle(config.model, { estimate: async () => ({ quota: 1e6, usage: 0 }) })).toBe(OBSTACLE.space);
    expect(await spaceObstacle(config.model, { estimate: async () => ({ quota: 1e12, usage: 0 }) })).toBeNull();
    expect(await spaceObstacle(config.model, undefined)).toBeNull();
  });

  test('goes back and forth and is kept nowhere', async () => {
    const { store, storage } = downloaded();
    const kept = [...storage.kept];
    const engines = fakeEngines({ reply: async (_, onText) => { onText('Good'); return { text: 'Good day. I am', cutOff: true }; } });
    const { session, states } = sessionOf({ store, engines });
    await session.start();
    await session.say('  Hello  ');
    await session.say('x'.repeat(1000));
    expect(session.lines.slice(0, 2)).toEqual([{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Good day.' }]);
    expect(session.lines[2].content).toHaveLength(config.conversation.longest);
    expect(states).toContain(TALK.answering);
    expect(engines.made[0].requests[1].messages.slice(1, 3)).toEqual(session.lines.slice(0, 2));
    expect([...storage.kept]).toEqual(kept);
  });

  test('frees the model when it is closed, whatever it is at', async () => {
    const loading = sessionOf({ engines: fakeEngines({ load: never }) });
    void loading.session.start();
    await vi.waitFor(() => expect(loading.engines.made).toHaveLength(1));
    loading.session.close();
    expect(loading.engines.made[0].disposed).toBe(true);

    const answering = sessionOf({ engines: fakeEngines({ reply: never }) });
    await answering.session.start();
    void answering.session.say('Hello');
    const told = answering.states.length;
    answering.session.close();
    expect(answering.engines.made[0].disposed).toBe(true);
    expect(answering.states).toHaveLength(told);

    const early = sessionOf();
    const starting = early.session.start();
    early.session.close();
    await starting;
    expect(early.engines.made).toHaveLength(0);
  });

  test('frees a model that fails, falls silent or says nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { store, storage } = storeOf();
    const broken = sessionOf({ engines: fakeEngines({ load: async () => { throw new Error('device lost'); } }), store });
    await broken.session.start();
    await broken.session.agree();
    expect([broken.session.state, broken.engines.made[0].disposed, storage.kept.size]).toEqual([TALK.failed, true, 0]);

    const silent = sessionOf({ engines: fakeEngines({ reply: never }), settings: { ...config, reply: { ...config.reply, stallSeconds: 0.01 } } });
    await silent.session.start();
    void silent.session.say('Hello');
    await vi.waitFor(() => expect(silent.session.state).toBe(TALK.failed));
    expect(silent.engines.made[0].disposed).toBe(true);

    const empty = sessionOf({ engines: fakeEngines({ reply: async () => ({ text: '<think>hm', cutOff: true }) }) });
    await empty.session.start();
    await empty.session.say('Hello');
    expect(empty.session.state).toBe(TALK.failed);
    warn.mockRestore();
  });
});

test('the worker is asked one thing at a time and ended with the engine', async () => {
  const sent: unknown[] = [];
  const terminate = vi.fn();
  const worker = { postMessage: (message: unknown) => void sent.push(message), terminate, onmessage: null, onerror: null } as unknown as Worker;
  const answer = (data: unknown): void => worker.onmessage?.(new MessageEvent('message', { data }));
  const engine = createTalkEngine(worker);
  const progress: number[] = [];
  const loaded = engine.load(config.model, (share) => progress.push(share));
  answer({ kind: 'part', value: 0.5 });
  answer({ kind: 'done' });
  await loaded;
  expect([progress, sent]).toEqual([[0.5], [{ kind: 'load', value: { id: config.model.id } }]]);
  const request = { messages: [], maxTokens: 1, temperature: 0 };
  const failing = engine.reply(request, () => undefined);
  answer({ kind: 'failed', value: 'device lost' });
  await expect(failing).rejects.toThrow('device lost');
  const crashing = engine.reply(request, () => undefined);
  worker.onerror?.({ message: '' } as ErrorEvent);
  await expect(crashing).rejects.toThrow();
  const cut = engine.reply(request, () => undefined);
  engine.dispose();
  await expect(cut).rejects.toThrow();
  expect(terminate).toHaveBeenCalled();
});

test('it is off until it is turned on, and its download can be removed', async () => {
  const { store } = downloaded();
  const told: boolean[] = [];
  const stop = store.subscribe((enabled) => told.push(enabled));
  expect(store.enabled).toBe(false);
  store.setEnabled(true);
  expect([store.enabled, await store.isDownloaded()]).toEqual([true, true]);
  stop();
  store.setEnabled(false);
  expect(told).toEqual([true]);
  await store.removeDownload();
  expect([await store.isDownloaded(), await store.holdsAnything()]).toEqual([false, false]);
});
