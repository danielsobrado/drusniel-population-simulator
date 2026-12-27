/**
 * What an author brings about in a scenario: a business lost, a store spoiled, bandits gathering. It happens on the
 * present day and is recorded like anything else; what follows from it is the simulation's own doing.
 */
import { SimulatorError } from '../errors';
import { chronicle } from '../history/chronicle';
import { fixed, round, sumOf } from '../numeric/python';
import { Month } from '../people/month';
import { loseWork } from '../people/work';
import type { Rules, Settings } from '../world/types';
import { assertConsistent } from './engine';
import { toldInTown, type Changed } from './player';
import { assembleSociety } from './society';
import type { Business, HistoryEvent, Incident, ScenarioState, SettlementEconomy, SettlementState } from './types';

export type Intervention = { readonly note?: string } & (
  | { readonly kind: 'disaster'; readonly businessId: string; readonly cause?: 'collapse' | 'fire' | 'flood' }
  /** `share` of the store that spoils, above 0 and at most 1. */
  | { readonly kind: 'granary-loss'; readonly settlementId: string; readonly share?: number }
  | { readonly kind: 'bandit-surge'; readonly routeId: string; readonly bandits?: number }
);

export interface Applied {
  readonly state: ScenarioState;
  readonly incidents: Incident[];
}

function found<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new SimulatorError('invalid_intervention', `No ${what} in this scenario`);
  return value;
}

const withNote = (text: string, note: string | undefined): string => (note ? `${text}: ${note}` : text);

const replaceTown = (state: ScenarioState, town: SettlementState): ScenarioState =>
  ({ ...state, settlements: state.settlements.map((s) => (s.settlementId === town.settlementId ? town : s)) });

/** The part of a good's making that is left when one of the businesses that make it is gone. */
function kept(businesses: readonly Business[], lost: Business): number {
  const posts = sumOf(businesses.filter((b) => b.good === lost.good), (b) => b.staff);
  return posts ? 1 - lost.staff / posts : 1;
}

/** Staff alone would not show the loss, as those who are left stay fully staffed. */
function capacityLost(econ: SettlementEconomy, businesses: readonly Business[], lost: Business): SettlementEconomy {
  if (!lost.good) return econ;
  const keep = kept(businesses, lost);
  return {
    ...econ,
    production: econ.production.map((line) => (line.good !== lost.good || line.source === 'hinterland' ? line : {
      ...line,
      units: round(line.units * keep, 4),
      inputs: Object.fromEntries(Object.entries(line.inputs).map(([g, u]) => [g, round(u * keep, 4)]))
    }))
  };
}

function disaster(state: ScenarioState, spec: Extract<Intervention, { kind: 'disaster' }>, config: Settings, rules: Rules): Applied {
  const has = (s: SettlementState): boolean => s.society.businesses.some((b) => b.id === spec.businessId);
  const town = found(state.settlements.find(has), `business ${spec.businessId}`);
  const { businesses } = town.society;
  const business = businesses.find((b) => b.id === spec.businessId) as Business;
  const cause = spec.cause ?? 'collapse';
  const verb = found<string>(config.causes[cause], `cause ${cause}`);
  // Its named workers lose their posts now, with the disaster as the reason.
  const m = Month.of(state, rules);
  const loss: Incident = {
    kind: 'disaster',
    message: withNote(`${business.name} ${verb}`, spec.note),
    settlementId: town.settlementId,
    businessId: business.id,
    facts: {
      cause, posts: business.staff, workers: business.filled, good: business.good,
      capacityLost: business.good ? round(1 - kept(businesses, business), 4) : 0
    },
    effects: [{ entityId: business.id, kind: 'destroyed', severity: 1 }]
  };
  for (const p of state.cast.people) {
    if (!p.alive || p.role !== 'worker' || p.businessId !== business.id) continue;
    loseWork(p, m, `Lost work: ${business.name} ${verb}`, { businessId: business.id, because: loss, facts: { closed: true } });
  }
  const society = assembleSociety(
    { ...town.society, businesses: businesses.filter((b) => b !== business) }, town.cohorts, rules.society, rules.simulation.calendar.daysPerMonth
  );
  const next = replaceTown(state, { ...town, society, economy: capacityLost(town.economy, businesses, business) });
  return {
    state: {
      ...next,
      cast: m.result(),
      trade: { ...state.trade, traders: state.trade.traders.map((t) => (t.owns.includes(business.id) ? { ...t, owns: t.owns.filter((id) => id !== business.id) } : t)) }
    },
    incidents: [loss, ...m.incidents]
  };
}

function granaryLoss(state: ScenarioState, spec: Extract<Intervention, { kind: 'granary-loss' }>, rules: Rules): Applied {
  const town = found(state.settlements.find((s) => s.settlementId === spec.settlementId), `settlement ${spec.settlementId}`);
  const share = spec.share ?? 0.5;
  if (!(share > 0 && share <= 1)) throw new SimulatorError('invalid_intervention', 'The share that spoils must be above 0 and at most 1');
  const good: string = rules.economy.food.good;
  const store = town.economy.inventory[good] ?? 0;
  const lost = round(store * share, 4);
  const left = round(store - lost, 4);
  return {
    state: replaceTown(state, { ...town, economy: { ...town.economy, inventory: { ...town.economy.inventory, [good]: left } } }),
    incidents: [{
      kind: 'granary-loss',
      message: withNote(`Blight spoiled ${fixed(share * 100)}% of ${town.name}'s granary (${fixed(lost)} rations)`, spec.note),
      settlementId: town.settlementId,
      facts: { share, rationsLost: lost, rationsLeft: left },
      effects: [{ entityId: town.settlementId, kind: 'food-lost', severity: share }]
    }]
  };
}

function banditSurge(state: ScenarioState, spec: Extract<Intervention, { kind: 'bandit-surge' }>): Applied {
  const route = found(state.trade.routes.find((r) => r.id === spec.routeId), `route ${spec.routeId}`);
  const bandits = spec.bandits ?? 5;
  if (!Number.isInteger(bandits) || bandits < 1 || bandits > 200) throw new SimulatorError('invalid_intervention', 'Between 1 and 200 bandits can gather');
  const [band, way] = route.mode === 'sea' ? ['pirates', 'sea lane'] : ['bandits', 'road'];
  return {
    state: { ...state, trade: { ...state.trade, routes: state.trade.routes.map((r) => (r === route ? { ...r, bandits: r.bandits + bandits } : r)) } },
    incidents: [{
      kind: 'bandit-surge',
      message: withNote(`${bandits} more ${band} gathered on the ${way} to ${route.centerName}`, spec.note),
      settlementId: route.settlementId,
      routeId: route.id,
      facts: { added: bandits, before: route.bandits },
      effects: [{ entityId: route.id, kind: 'danger', severity: Math.min(1, bandits / 20) }]
    }]
  };
}

/** Makes it happen without recording it. What happens is first among the incidents, and what comes of it at once follows. */
export function bringAbout(state: ScenarioState, spec: Intervention, rules: Rules): Applied {
  const config: Settings = rules.simulation.interventions[spec.kind];
  if (!config) throw new SimulatorError('invalid_intervention', `Unknown intervention ${spec.kind}`);
  const applied = spec.kind === 'disaster' ? disaster(state, spec, config, rules) : spec.kind === 'granary-loss' ? granaryLoss(state, spec, rules) : banditSurge(state, spec);
  const { category, importance, visibility } = config;
  const first = Object.assign(applied.incidents[0], { category, importance, visibility });
  return { ...applied, incidents: [first, ...applied.incidents.slice(1)] };
}

export function intervene(state: ScenarioState, spec: Intervention, rules: Rules): Changed {
  const applied = bringAbout(state, spec, rules);
  const [first, ...rest] = applied.incidents;
  const { day } = state.date;
  const seq = state.historySeq;
  const head = chronicle([first], applied.state.cast, applied.state.trade, seq, day, rules, { source: 'intervention', precision: 'day' });
  const caused = rest.map((i) => (i.because === first ? { ...i, causedBy: [head.events[0].id] } : i));
  const tail = chronicle(caused, head.cast, head.trade, seq + 1, day, rules, { precision: 'day' });
  const events: HistoryEvent[] = [...head.events, ...tail.events];
  const next: ScenarioState = { ...applied.state, cast: tail.cast, trade: tail.trade, travel: toldInTown(state.travel, events, rules), historySeq: seq + events.length };
  // A town may be short of named people until the month closes, so that is not checked here.
  assertConsistent(next.settlements, next.cast, next.trade, rules, `after ${spec.kind}`, false);
  return { state: next, events };
}
