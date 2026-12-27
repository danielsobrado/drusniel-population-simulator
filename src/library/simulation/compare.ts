/** What went differently in two scenarios, or in one and a copy taken of it earlier. */
import { sorted, unique, sortBy } from '../numeric/collections';
import { count, round } from '../numeric/python';
import type { HistoryEvent, ScenarioState, SettlementState } from './types';

export interface Pair {
  readonly a: number;
  readonly b: number;
  readonly delta: number;
}

export interface Comparison {
  readonly dates: { readonly a: string; readonly b: string; readonly same: boolean };
  readonly settlements: readonly {
    readonly settlementId: string;
    readonly name: string;
    readonly measures: Readonly<Record<string, Pair>>;
    readonly production: readonly ({ readonly good: string } & Pair)[];
  }[];
  readonly routes: readonly { readonly routeId: string; readonly name: string; readonly bandits: Pair }[];
  readonly people: {
    readonly compared: number;
    readonly onlyA: number;
    readonly onlyB: number;
    readonly changed: readonly { readonly personId: string; readonly name: string; readonly a: Readonly<Record<string, unknown>>; readonly b: Readonly<Record<string, unknown>> }[];
  };
  readonly history: {
    /** Events that both share, from the start. */
    readonly shared: number;
    readonly kinds: readonly ({ readonly kind: string } & Pair)[];
    readonly notableA: readonly HistoryEvent[];
    readonly notableB: readonly HistoryEvent[];
  };
}

const pair = (a: number, b: number): Pair => ({ a, b, delta: round(b - a, 4) });

const measures = (s: SettlementState): Record<string, number> => ({
  population: s.population,
  employed: s.society.employment.employed,
  unemployed: s.society.employment.unemployed,
  businesses: s.society.businesses.length,
  foodSecurity: round(s.economy.food.security, 3),
  treasury: round(s.economy.treasury, 1),
  tradeBalance: round(s.economy.tradeBalance, 1),
  shortages: s.economy.shortages.length
});

export function compare(a: ScenarioState, b: ScenarioState, eventsA: readonly HistoryEvent[], eventsB: readonly HistoryEvent[], limit = 100): Comparison {
  const others = new Map(b.settlements.map((s) => [s.settlementId, s]));
  const settlements = a.settlements.flatMap((s) => {
    const t = others.get(s.settlementId);
    if (!t) return [];
    const [ma, mb] = [measures(s), measures(t)];
    const made = (x: SettlementState): Map<string, number> => new Map(x.economy.production.map((line) => [line.good, line.produced]));
    const [pa, pb] = [made(s), made(t)];
    return [{
      settlementId: s.settlementId,
      name: s.name,
      measures: Object.fromEntries(Object.keys(ma).map((k) => [k, pair(ma[k], mb[k])])),
      production: sorted(unique([...pa.keys(), ...pb.keys()])).map((good) => ({ good, ...pair(pa.get(good) ?? 0, pb.get(good) ?? 0) })).filter((row) => Math.abs(row.delta) >= 0.005)
    }];
  });
  const routesB = new Map(b.trade.routes.map((r) => [r.id, r]));
  const towns = new Map([...a.settlements, ...b.settlements].map((s) => [s.settlementId, s.name]));
  const places = new Map([...a.settlements, ...b.settlements].flatMap((s) => s.society.businesses.map((x) => [x.id, x.name] as const)));
  const seen = (p: ScenarioState['cast']['people'][number]): Record<string, unknown> => ({
    alive: p.alive, role: p.role, settlement: towns.get(p.settlementId) ?? p.settlementId, workplace: p.businessId ? places.get(p.businessId) ?? p.businessId : null
  });
  const peopleB = new Map(b.cast.people.map((p) => [p.id, p]));
  const changed = a.cast.people.flatMap((p) => {
    const q = peopleB.get(p.id);
    if (!q) return [];
    const [before, after] = [seen(p), seen(q)];
    return Object.keys(before).some((k) => before[k] !== after[k]) ? [{ personId: p.id, name: `${p.name} ${p.family}`, a: before, b: after }] : [];
  });
  const both = count(a.cast.people, (p) => peopleB.has(p.id));
  let shared = 0;
  while (shared < eventsA.length && shared < eventsB.length && (eventsA[shared] === eventsB[shared] || JSON.stringify(eventsA[shared]) === JSON.stringify(eventsB[shared]))) shared += 1;
  const [afterA, afterB] = [eventsA.slice(shared), eventsB.slice(shared)];
  const kinds = unique([...afterA, ...afterB].map((e) => e.kind)).map((kind) => ({ kind, ...pair(count(afterA, (e) => e.kind === kind), count(afterB, (e) => e.kind === kind)) }));
  return {
    dates: { a: a.date.label, b: b.date.label, same: a.date.day === b.date.day },
    settlements,
    routes: a.trade.routes.flatMap((r) => {
      const other = routesB.get(r.id);
      return other ? [{ routeId: r.id, name: `${r.settlementName} – ${r.centerName}`, bandits: pair(r.bandits, other.bandits) }] : [];
    }),
    people: { compared: both, onlyA: a.cast.people.length - both, onlyB: b.cast.people.length - both, changed: changed.slice(0, limit) },
    history: {
      shared,
      kinds: sortBy(kinds, (k) => [-(k.a + k.b), k.kind]),
      notableA: afterA.filter((e) => e.importance >= 4).slice(0, limit),
      notableB: afterB.filter((e) => e.importance >= 4).slice(0, limit)
    }
  };
}
