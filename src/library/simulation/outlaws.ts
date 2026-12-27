/**
 * Outlaws with a camp and names: a band on every road out of a town, drawn from its people. A camp is founded once, and
 * the ordinary months decide who is caught, gives up or joins. Whoever the player slays dies here too.
 */
import { CAMP } from '../economy/bandits';
import { withFoodNeed } from '../economy/step';
import { chronicle } from '../history/chronicle';
import { add, countBy, groupBy, indexBy, maxBy, sortBy, unique } from '../numeric/collections';
import { sum } from '../numeric/python';
import { Random } from '../numeric/random';
import { ageOf, bandOf, COHORT_OF } from '../people/ages';
import { withBackstory } from '../people/backstory';
import { bury } from '../people/family';
import { promote } from '../people/focus';
import { Month } from '../people/month';
import { SLAIN } from '../people/regard';
import { Ties } from '../people/relationships';
import { unseat } from '../people/work';
import { personRules } from '../peoples/physiology';
import { combined } from '../peoples/population';
import type { Rules } from '../world/types';
import { assertConsistent } from './engine';
import { toldInTown, type Changed } from './player';
import { assembleSociety } from './society';
import { totalOf, type Person, type ScenarioState, type SettlementState, type TieKind } from './types';

/** People who come into focus between two months are counted apart from those of the month. */
const BETWEEN_MONTHS = 10_000;

export const monthNow = (state: ScenarioState, rules: Rules): Month => Month.of(state, rules, BETWEEN_MONTHS);

export function settled(state: ScenarioState, rules: Rules, what: string): ScenarioState {
  assertConsistent(state.settlements, state.cast, state.trade, rules, `after ${what}`, false);
  return state;
}

/** Gives every road on land without a lair a camp. The same state comes back where there is nothing to do. */
export function foundCamps(state: ScenarioState, rules: Rules): Changed {
  const [least, most] = rules.economy.camps.band;
  const open = new Set(state.trade.routes.filter((r) => r.mode === 'land' && r.lair === null).map((r) => r.id));
  if (open.size === 0) return { state, events: [] };
  const m = monthNow(state, rules);
  const towns = indexBy(state.settlements, (s) => s.settlementId);
  const named = countBy(state.cast.people.filter((p) => p.alive && p.role === 'outlaw'), (p) => p.routeId);
  const routes = state.trade.routes.map((old) => {
    if (!open.has(old.id)) return old;
    const bandits = Math.max(old.bandits, new Random(`${state.seed}:${old.id}:camp`).int(least, most));
    const route = { ...old, bandits, floor: least, lair: CAMP };
    const joining = Math.max(0, Math.min(bandits, most) - (named.get(old.id) ?? 0));
    for (let n = 0; n < joining; n += 1) promote(towns.get(old.settlementId) as SettlementState, m, new Map(), route);
    m.budget[old.settlementId] = (m.budget[old.settlementId] ?? 0) + joining;
    return route;
  });
  const { day } = state.date;
  const told = chronicle(m.incidents, m.result({ arrivals: state.cast.arrivals + m.incidents.length }), { ...state.trade, routes }, state.historySeq, day, rules, { precision: 'day' });
  const past = withBackstory(told.cast, state.historySeq + told.events.length, day, state.settlements, rules, state.seed);
  const events = [...told.events, ...past.events];
  return { events, state: settled({ ...state, cast: past.cast, trade: told.trade, historySeq: state.historySeq + events.length }, rules, 'the camps') };
}

/** The town with one person fewer, of their people and age. */
export function without(town: SettlementState, p: Person, day: number, rules: Rules): SettlementState {
  const { people, calendar } = rules.simulation;
  const { ancestryId } = p.identity;
  const key = ancestryId in town.ancestries ? ancestryId : Object.keys(town.ancestries)[0];
  const group = town.ancestries[key];
  let band: 'children' | 'adults' | 'elders' = COHORT_OF[bandOf(ageOf(p, day, people), personRules(people, ancestryId))];
  // The population grows old on its own: where it has nobody of that age, one of the fullest is taken.
  if (!group[band]) band = maxBy(['adults', 'elders', 'children'] as const, (b) => group[b]) ?? band;
  const ancestries = { ...town.ancestries, [key]: { ...group, [band]: Math.max(0, group[band] - 1) } };
  const cohorts = combined(ancestries);
  const population = totalOf(cohorts);
  return {
    ...town,
    ancestries,
    cohorts,
    population,
    deaths: town.deaths + town.population - population,
    society: withFoodNeed(assembleSociety(town.society, cohorts, rules.society, calendar.daysPerMonth), town.economy, rules)
  };
}

/** The player has slain these outlaws. Anybody else is left as they are. */
export function slay(state: ScenarioState, ids: Iterable<string>, rules: Rules): Changed {
  const m = monthNow(state, rules);
  const towns = indexBy(state.settlements, (s) => s.settlementId);
  const roads = indexBy(state.trade.routes, (r) => r.id);
  const slain = new Map<string, number>();
  for (const id of unique(ids)) {
    const p = m.people.get(id);
    const road = roads.get(p?.routeId ?? '');
    if (!p?.alive || p.role !== 'outlaw' || !road) continue;
    bury(p, m, false, { told: `${p.name} ${p.family}, outlaw on the ${road.settlementName} road, was slain by a traveller`, cause: SLAIN });
    add(slain, road.id, 1);
    towns.set(p.settlementId, without(towns.get(p.settlementId) as SettlementState, p, m.day, rules));
  }
  if (slain.size === 0) return { state, events: [] };
  const touched = unique([...slain.keys()].map((id) => roads.get(id)?.settlementId as string));
  unseat(m, touched.map((id) => towns.get(id) as SettlementState));
  const trade = { ...state.trade, routes: state.trade.routes.map((r) => (slain.has(r.id) ? { ...r, bandits: Math.max(0, r.bandits - (slain.get(r.id) ?? 0)) } : r)) };
  const told = chronicle(m.incidents, m.result({ deaths: state.cast.deaths + sum(slain.values()) }), trade, state.historySeq, m.day, rules, { source: 'player', precision: 'day' });
  return {
    events: told.events,
    state: settled({
      ...state,
      settlements: state.settlements.map((s) => towns.get(s.settlementId) as SettlementState),
      cast: told.cast,
      trade: told.trade,
      travel: toldInTown(state.travel, told.events, rules),
      historySeq: state.historySeq + told.events.length
    }, rules, 'a fight')
  };
}

/** Kind, a and b, as in a relationship. */
export type KinLink = readonly [TieKind, string, string];

function relation(outlaw: Person, other: Person, rules: Rules, orphans: ReadonlySet<string>): KinLink | null {
  const { people } = rules.simulation;
  const [elder, younger] = sortBy([outlaw, other], (p) => [p.birthDay, p.id]);
  const gap = (younger.birthDay - elder.birthDay) / people.daysPerYear;
  if (gap <= rules.economy.outlawKin.siblingGap) return ['sibling', elder.id, younger.id];
  const oldest = (personRules(people, elder.identity.ancestryId).fertilityAges ?? [0, people.marryUntilAge])[1];
  const buried = orphans.has(`${younger.id}|${elder.sex === 'female' ? 'mother' : 'father'}`);
  return people.parentMinAge <= gap && gap <= oldest && !buried ? ['parent', elder.id, younger.id] : null;
}

/**
 * Outlaws of the camps came into focus alone, but one who shares a surname, a people and a fitting age with somebody at
 * home turns out to be their kin. `orphans`: `person|mother` or `person|father`, whom history says they have lost.
 */
export function findKin(state: ScenarioState, rules: Rules, orphans: ReadonlySet<string>): KinLink[] {
  const { cast } = state;
  const ties = new Ties(cast.relationships, cast.relSeq);
  const camps = new Set(state.trade.routes.filter((r) => r.lair === CAMP).map((r) => r.id));
  const people = indexBy(cast.people, (p) => p.id);
  const key = (p: Person): string => `${p.settlementId}|${p.identity.ancestryId}|${p.family}`;
  const family = (id: string): string[] => (['parent', 'spouse', 'sibling'] as const).flatMap((kind) => ties.of(id, kind, { ended: true }).map((t) => (t.a === id ? t.b : t.a)));
  const home = groupBy(cast.people.filter((p) => p.alive && !['outlaw', 'imprisoned', 'child'].includes(p.role)
    && ties.parents(p.id).length === 0 && !family(p.id).some((x) => people.get(x)?.role === 'outlaw')), key);
  const links: KinLink[] = [];
  for (const outlaw of cast.people) {
    if (!outlaw.alive || !camps.has(outlaw.routeId ?? '') || family(outlaw.id).length > 0) continue;
    const near = home.get(key(outlaw)) ?? [];
    for (const p of sortBy(near, (x) => [Math.abs(x.birthDay - outlaw.birthDay), x.id])) {
      const link = relation(outlaw, p, rules, orphans);
      if (!link) continue;
      near.splice(near.indexOf(p), 1);
      links.push(link);
      break;
    }
  }
  return links;
}

export function tieKin(state: ScenarioState, links: readonly KinLink[]): ScenarioState {
  if (links.length === 0) return state;
  const ties = new Ties(state.cast.relationships, state.cast.relSeq);
  const born = new Map(state.cast.people.map((p) => [p.id, p.birthDay]));
  for (const [kind, a, b] of links) ties.add(kind, a, b, born.get(b) ?? 0, 'generated');
  return { ...state, cast: { ...state.cast, relationships: ties.items, relSeq: ties.seq } };
}
