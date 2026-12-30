import { describe, expect, test } from 'vitest';
import { ageOf } from '../src/library/people/ages';
import { Ties } from '../src/library/people/relationships';
import { readyRules, withSettings } from '../src/library/simulation/rules';
import { Simulation } from '../src/library/simulation/session';
import { sumOf } from '../src/library/numeric/python';
import { ilondar, SETTINGS } from './support/ilondar';

const start = (seed = 7): Simulation => Simulation.create(ilondar(), { seed, id: 'test' });

describe('a simulation', () => {
  test('comes out the same however it is stepped, saved, copied or played again', () => {
    const whole = start();
    whole.step(400);
    const parts = start();
    for (const days of [1, 29, 45, 200, 125]) parts.step(days);
    expect(parts.checksum).toBe(whole.checksum);
    expect(parts.journal).toEqual([{ op: 'advance', days: 400 }]);

    const loaded = Simulation.load(ilondar(), JSON.parse(JSON.stringify(whole.save())));
    const copy = whole.fork();
    whole.step(90);
    loaded.step(90);
    copy.step(90);
    expect(loaded.checksum).toBe(whole.checksum);
    expect(copy.checksum).toBe(whole.checksum);
    const again = Simulation.replay(ilondar(), whole.save());
    expect(again.checksum).toBe(whole.checksum);
    expect(again.history.all).toEqual(whole.history.all);
  });

  test('goes back to a kept moment, and from there another way', () => {
    const sim = start();
    sim.step(60);
    const kept = sim.snapshot();
    const was = sim.checksum;
    const events = sim.history.all.length;
    sim.step(60);
    const later = sim.checksum;
    sim.restore(kept);
    expect(sim.checksum).toBe(was);
    expect(sim.history.all).toHaveLength(events);
    sim.intervene({ kind: 'granary-loss', settlementId: sim.state.settlements[0].settlementId, share: 0.9 });
    sim.step(60);
    expect(sim.checksum).not.toBe(later);
  });

  test('refuses what makes no sense', () => {
    const sim = start();
    expect(() => sim.step(0)).toThrow('whole number');
    expect(() => sim.intervene({ kind: 'disaster', businessId: 'nothing' })).toThrow('No business');
    expect(() => sim.intervene({ kind: 'granary-loss', settlementId: sim.state.settlements[0].settlementId, share: 2 })).toThrow('share');
    expect(() => Simulation.create(ilondar(), { scope: { type: 'settlements', settlementIds: ['nowhere'] } })).toThrow('Unknown settlement');
    expect(() => Simulation.load(ilondar(), {} as never)).toThrow('not a saved simulation');
  });

  test('can be changed right after outlaws are slain, in the middle of a month or at its end', () => {
    for (const days of [30, 37]) {
      const sim = start(9);
      sim.step(days);
      sim.outlaws();
      const slain = sim.state.cast.people.filter((p) => p.alive && p.role === 'outlaw').slice(0, 3).map((p) => p.id);
      expect(slain.length).toBeGreaterThan(0);
      sim.outlaws({ slain, evidence: slain.map((person) => ({ person, trace: 1 })) });
      sim.intervene({ kind: 'bandit-surge', routeId: sim.state.trade.routes[0].id });
      sim.step(60);
      expect(sim.validate()).toEqual([]);
      expect(sim.state.cast.people.filter((p) => slain.includes(p.id)).every((p) => !p.alive)).toBe(true);
    }
  });
});

describe('over twenty years', () => {
  const sim = start(3);
  sim.step(360 * 20);
  const { state } = sim;

  test('the history holds together', () => {
    expect(sim.validate()).toEqual([]);
  });

  test('towns build homes for those who have none', () => {
    for (const town of state.settlements) {
      const households = sumOf(town.society.households, (g) => g.households);
      expect(town.society.overcrowdedHouseholds / households).toBeLessThan(0.03);
    }
  });

  test('nobody marries close kin', () => {
    const config = readyRules(sim.rules).simulation.people;
    const without = (id: string): Ties => new Ties(state.cast.relationships.filter((t) => t.id !== id), 0);
    const married = state.cast.relationships.filter((t) => t.kind === 'spouse' && t.since > 0);
    expect(married.length).toBeGreaterThan(5);
    for (const tie of married) expect(without(tie.id).closeKin(tie.a, tie.b)).toBe(false);
    for (const p of state.cast.people) if (p.role === 'worker' && p.alive) expect(ageOf(p, sim.day, config)).toBeGreaterThanOrEqual(config.ages.adult[0]);
  });

  test('masters who are gone neither own nor spend', () => {
    expect(state.trade.traders.filter((t) => !t.active && t.owns.length > 0)).toEqual([]);
  });

  test('stories say who somebody is', () => {
    const [first] = state.cast.people.filter((p) => p.alive && p.role === 'worker');
    const context = sim.stories.of(first.id);
    expect(context.identity.name).toBe(`${first.name} ${first.family}`);
    expect(context.milestones.length).toBeGreaterThan(0);
  });
});

test('changed settings reach the simulation, and only the new one', () => {
  const rules = withSettings(SETTINGS.rules, { 'simulation.demography.birthsPerAdultPerYear': 0 });
  const sim = Simulation.create(ilondar(), { seed: 7, rules });
  sim.step(360);
  expect(sumOf(sim.state.settlements, (s) => s.births)).toBe(0);
  const other = start();
  other.step(360);
  expect(sumOf(other.state.settlements, (s) => s.births)).toBeGreaterThan(0);
});

test.each([1212, 7, 99])('nobody starts with a wedding to come: seed %i', (seed) => {
  const sim = Simulation.create(ilondar(), { seed, scope: { type: 'delved' } });
  const weddings = sim.state.cast.relationships.filter((tie) => tie.kind === 'spouse').map((tie) => tie.since);
  expect(weddings.length).toBeGreaterThan(0);
  expect(Math.max(...weddings)).toBeLessThanOrEqual(0);
});
