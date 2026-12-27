import { describe, expect, test } from 'vitest';
import { indexBy } from '../src/library/numeric/collections';
import { plotting } from '../src/library/plots/types';
import { withSettings } from '../src/library/simulation/rules';
import { Simulation } from '../src/library/simulation/session';
import { rumoursOf } from '../src/library/story/rumours';
import { ilondar, SETTINGS } from './support/ilondar';

const lively = withSettings(SETTINGS.rules, { 'simulation.plots.hatchPerMonth': 0.25 });

describe('plots', () => {
  const sim = Simulation.create(ilondar(), { seed: 8, rules: lively });
  sim.step(360 * 12);
  const plots = sim.state.plots ?? [];
  const events = sim.history.all;

  test('begin, and come to every kind of end', () => {
    expect(plots.length).toBeGreaterThan(20);
    for (const stage of ['done', 'failed', 'exposed', 'abandoned']) expect(plots.some((p) => p.stage === stage), stage).toBe(true);
    expect(sim.validate()).toEqual([]);
  });

  test('can be followed from the first thought to the end', () => {
    for (const plot of plots) {
      const own = sim.history.query({ entity: plot.id });
      expect(own[0].kind).toBe('plot-hatched');
      expect(plot.origin).toBe(own[0].id);
      const end = own.find((e) => ['plot-exposed', 'plot-carried-out', 'plot-abandoned'].includes(e.kind));
      if (end) expect(end.causedBy).toContain(own[0].id);
      expect(plotting(plot)).toBe(plot.ended === null);
    }
  });

  test('stay secret: the town hears only whispers and what came out', () => {
    const secret = new Set(['plot-hatched', 'plot-joined', 'plot-refused', 'plot-led', 'plot-carried-out', 'plot-abandoned']);
    expect(rumoursOf(sim).filter((r) => secret.has(r.event.kind))).toEqual([]);
    const strangers = sim.state.cast.people.filter((p) => p.knowledge.some((k) => k.how === 'rumour' && secret.has(sim.history.get(k.eventId)?.kind ?? '')));
    expect(strangers).toEqual([]);
    for (const e of events) if (e.kind === 'plot-whispered') expect(e.participants).toEqual([]);
  });

  test('put whoever is found out in prison, by the deed they planned', () => {
    const people = indexBy(sim.state.cast.people, (p) => p.id);
    const caught = events.filter((e) => e.kind === 'caught' && e.relatedEntities.some((x) => x.startsWith('plot:')));
    expect(caught.length).toBeGreaterThan(5);
    for (const e of caught) {
      expect(sim.history.get(e.causedBy[0])?.kind).toBe('plot-exposed');
      expect(people.has(e.participants[0].personId)).toBe(true);
    }
  });

  test('change the world when they succeed', () => {
    const done = events.filter((e) => e.kind === 'plot-carried-out');
    expect(done.length).toBeGreaterThan(2);
    for (const deed of done) expect(sim.history.consequences(deed.id).length).toBeGreaterThan(0);
  });
});

test('nobody plots where the rules know no plots', () => {
  const { plots: _, ...simulation } = SETTINGS.rules.simulation;
  const sim = Simulation.create(ilondar(), { seed: 8, rules: { ...SETTINGS.rules, simulation } });
  sim.step(720);
  expect(sim.state.plots).toBeUndefined();
  expect(sim.history.all.some((e) => e.kind.startsWith('plot-'))).toBe(false);
});

test('rumours travel to other towns with those who travel', () => {
  const sim = Simulation.create(ilondar(), { seed: 8, rules: lively });
  const rumours = Array.from({ length: 18 }, () => {
    sim.step(30);
    return rumoursOf(sim);
  }).flat();
  expect(rumours.some((r) => r.towns.length > 1)).toBe(true);
  expect(rumours.some((r) => r.heading.length > 0)).toBe(true);
  expect(rumours.some((r) => r.heard > 0)).toBe(true);
  for (const r of rumours) expect(['public', 'settlement']).toContain(r.event.visibility);
});
