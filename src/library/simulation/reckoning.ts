/**
 * What follows from the people the player has slain. Nobody knows who did it unless somebody saw and lived to tell, or
 * the guards followed the traces. The family may then take revenge, and the guards may have had enough.
 */
import { CAMP, guardsIn } from '../economy/bandits';
import { chronicle } from '../history/chronicle';
import { AVENGER, BLAMED } from '../history/recorder';
import { add, indexBy, unique } from '../numeric/collections';
import { count, round, sumOf } from '../numeric/python';
import { Random } from '../numeric/random';
import { familyOf } from '../people/regard';
import { Ties } from '../people/relationships';
import type { Rules, Settings } from '../world/types';
import { monthNow, settled } from './outlaws';
import { playerEvents, type Changed } from './player';
import type { HistoryEvent, Person, Route, ScenarioState, SettlementState } from './types';

/** What could lay a killing to the player. */
export interface Evidence {
  /** The slain. */
  readonly person: string;
  /** Who could see it done. */
  readonly witnesses?: readonly string[];
  /** How plainly what is left points to the player, 0 to 1. */
  readonly trace?: number;
}

export interface BlameCase {
  readonly victim: string;
  readonly how: 'seen' | 'traces';
  /** Whether the guards know. */
  readonly guards: boolean;
  readonly told: readonly string[];
}

/** How well a town is guarded, 0 to 1. */
export function watchfulness(town: SettlementState, rules: Rules): number {
  const needed = (town.population / 1000) * rules.society.needs.securityPerThousand;
  return needed ? Math.min(1, guardsIn(town) / needed) : 0;
}

export function findBlame(state: ScenarioState, evidence: Iterable<Evidence>, met: ReadonlySet<string>, rules: Rules): BlameCase[] {
  const config = rules.economy.reckoning;
  const people = indexBy(state.cast.people, (p) => p.id);
  const ties = new Ties(state.cast.relationships, state.cast.relSeq);
  const towns = indexBy(state.settlements, (s) => s.settlementId);
  const knownIn = new Set([...met].flatMap((id) => people.get(id)?.settlementId ?? []));
  const cases: BlameCase[] = [];
  for (const { person, witnesses = [], trace = 0 } of evidence) {
    const victim = people.get(person);
    const town = towns.get(victim?.settlementId ?? '');
    if (!victim || !town) continue;
    const traced = new Random(`${state.seed}:${victim.id}:blame`).random() < trace * watchfulness(town, rules) * (knownIn.has(town.settlementId) ? 1 : config.stranger);
    const saw = witnesses.flatMap((id) => people.get(id) ?? []).filter((p) => p.alive && p.id !== victim.id);
    // Outlaws do not talk to guards; others do, the more honest the likelier.
    const reported = saw.some((w) => w.role !== 'outlaw' && w.role !== 'imprisoned' && w.settlementId === town.settlementId
      && new Random(`${state.seed}:${victim.id}:${w.id}:report`).random() < config.report + w.personality.honesty);
    if (saw.length === 0 && !traced) continue;
    const kin = familyOf(victim.id, people, ties).filter(([p]) => p.alive).map(([p]) => p.id);
    cases.push({ victim: victim.id, how: saw.length > 0 ? 'seen' : 'traces', guards: reported || traced, told: unique([...kin, ...saw.map((w) => w.id)]) });
  }
  return cases;
}

export function layBlame(state: ScenarioState, cases: readonly BlameCase[], rules: Rules): Changed {
  const people = indexBy(state.cast.people, (p) => p.id);
  return playerEvents(state, cases.map((c) => {
    const victim = people.get(c.victim) as Person;
    return {
      kind: BLAMED,
      message: `${c.guards ? 'The guards' : 'Some'} learned that a traveller slew ${victim.name} ${victim.family}`,
      settlementId: victim.settlementId,
      participants: c.told.map((personId) => ({ personId, role: 'told' })),
      relatedEntities: [victim.id],
      facts: { victim: victim.id, how: c.how, guards: c.guards },
      category: 'crime',
      importance: 4,
      visibility: 'participants'
    };
  }), rules);
}

/** The bold and the lawless are likelier to avenge a relative than the careful and those with much to lose. */
function revengeChance({ personality, profile, role }: Person, relation: string, hasYoung: boolean, config: Settings): number {
  let chance = config.base * (1 - personality.caution) * (1.5 - personality.honesty);
  if (profile) chance *= config.temperament[profile.temperament] ?? 1;
  for (const value of profile?.values ?? []) chance *= config.values[value] ?? 1;
  if (relation === 'brother' || relation === 'sister') chance *= config.sibling;
  chance *= (role === 'worker' ? config.working : 1) * (hasYoung ? config.young : 1);
  return Math.min(config.most, chance);
}

/** Relatives whose mind is made up by now, as person and victim. `decided`: who has taken it up before. */
export function findAvengers(state: ScenarioState, blamed: readonly HistoryEvent[], decided: ReadonlySet<string>, rules: Rules): [string, string][] {
  const config = rules.economy.reckoning.revenge;
  const people = indexBy(state.cast.people, (p) => p.id);
  const ties = new Ties(state.cast.relationships, state.cast.relSeq);
  const camps = new Set(state.trade.routes.filter((r) => r.lair === CAMP).map((r) => r.settlementId));
  const out = new Map<string, string>();
  for (const event of blamed) {
    const victim = String(event.facts.victim);
    const relations = new Map(familyOf(victim, people, ties).map(([p, relation]) => [p.id, relation]));
    for (const { personId } of event.participants) {
      const p = people.get(personId);
      const relation = relations.get(personId);
      // The old, the young and caravan masters stay at home.
      if (!p?.alive || !relation || decided.has(p.id) || out.has(p.id) || (p.role !== 'worker' && p.role !== 'unemployed') || p.journeyId || !camps.has(p.settlementId)) continue;
      const random = new Random(`${state.seed}:${victim}:${p.id}:revenge`);
      if (state.date.day - event.day < random.int(config.days[0], config.days[1])) continue;
      const hasYoung = ties.children(p.id).some((x) => people.get(x)?.alive && people.get(x)?.role === 'child');
      if (random.random() < revengeChance(p, relation, hasYoung, config)) out.set(p.id, victim);
    }
  }
  return [...out];
}

/** They leave home and work and join the outlaws of their town. */
export function avenge(state: ScenarioState, sworn: readonly (readonly [string, string])[], rules: Rules): Changed {
  if (sworn.length === 0) return { state, events: [] };
  const m = monthNow(state, rules);
  const camps = new Map(state.trade.routes.filter((r) => r.lair === CAMP).map((r) => [r.settlementId, r]));
  const joined = new Map<string, number>();
  for (const [id, victim] of sworn) {
    const p = m.person(id);
    const slain = m.person(victim);
    const route = camps.get(p.settlementId) as Route;
    m.ties.end(id, m.day, ['employer']);
    const oath = `took to the road to avenge ${slain.name} ${slain.family}`;
    m.note(p, AVENGER, `T${oath.slice(1)}`, {
      message: `${p.name} ${p.family} ${oath}`,
      related: { routeId: route.id, relatedEntities: [victim], category: 'crime', importance: 5, visibility: 'household' }
    }, { role: 'outlaw', routeId: route.id, businessId: null, profession: null, idleMonths: 0 });
    add(joined, route.id, 1);
  }
  const trade = { ...state.trade, routes: state.trade.routes.map((r) => (joined.has(r.id) ? { ...r, bandits: r.bandits + (joined.get(r.id) ?? 0) } : r)) };
  const told = chronicle(m.incidents, m.result(), trade, state.historySeq, m.day, rules, { precision: 'day' });
  return { events: told.events, state: settled({ ...state, cast: told.cast, trade: told.trade, historySeq: state.historySeq + told.events.length }, rules, 'an oath of revenge') };
}

export const isAvenger = (p: Person): boolean => p.role === 'outlaw' && p.events.some((e) => e.kind === AVENGER);

/** How a town's guards stand to the player: null where they know of nothing. In time they let it rest. */
export function watchOf(town: SettlementState, state: ScenarioState, blamed: readonly HistoryEvent[], rules: Rules): { known: number; turnAway: boolean } | null {
  const config = rules.economy.reckoning.guards;
  const known = count(blamed, (e) => e.facts.guards && e.settlementId === town.settlementId && state.date.day - e.day < config.forget);
  if (!known) return null;
  const posts = new Set(town.society.businesses.filter((b) => b.sector === 'security').map((b) => b.id));
  const guards = state.cast.people.filter((p) => p.alive && p.role === 'worker' && posts.has(p.businessId ?? '')).map((p) => p.personality);
  const temper = guards.length > 0 ? 1 + sumOf(guards, (g) => g.honesty - g.caution) / guards.length : 1;
  return { known, turnAway: guardsIn(town) > 0 && known >= Math.max(1, round(config.patience * temper)) };
}
