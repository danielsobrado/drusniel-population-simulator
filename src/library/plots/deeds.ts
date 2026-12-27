/** What a plot that succeeds does to the world. Each deed goes through the same doors as everything else that happens. */
import { fixed, round } from '../numeric/python';
import { bury } from '../people/family';
import { unseat } from '../people/work';
import { bringAbout } from '../simulation/interventions';
import { monthNow, without } from '../simulation/outlaws';
import type { Incident, ScenarioState, SettlementState } from '../simulation/types';
import type { Rules, Settings } from '../world/types';
import type { Plot } from './types';

export interface Done {
  readonly state: ScenarioState;
  /** What everybody sees of it; who did it is not said. */
  readonly incidents: readonly Incident[];
}

const withTown = (state: ScenarioState, town: SettlementState): ScenarioState =>
  ({ ...state, settlements: state.settlements.map((s) => (s.settlementId === town.settlementId ? town : s)) });

const homeOf = (state: ScenarioState, plot: Plot): SettlementState => state.settlements.find((s) => s.settlementId === plot.settlementId) as SettlementState;

/** Coins that leave the treasury; the masters among the plotters keep their part of it. */
function plunder(state: ScenarioState, plot: Plot, share: number, tell: (coins: string, town: SettlementState) => Omit<Incident, 'settlementId'>): Done {
  const town = homeOf(state, plot);
  const taken = round(Math.max(0, town.economy.treasury) * share, 2);
  const traders = new Set(state.cast.people.filter((p) => p.traderId && plot.members.some((m) => m.personId === p.id)).map((p) => p.traderId));
  const part = round(taken / plot.members.length, 2);
  return {
    state: {
      ...withTown(state, { ...town, economy: { ...town.economy, treasury: round(town.economy.treasury - taken, 2) } }),
      trade: { ...state.trade, traders: state.trade.traders.map((t) => (traders.has(t.id) ? { ...t, purse: round(t.purse + part, 2) } : t)) }
    },
    incidents: [{ ...tell(fixed(taken), town), settlementId: town.settlementId, facts: { taken } }]
  };
}

export const DEEDS: Readonly<Record<string, (state: ScenarioState, plot: Plot, deed: Settings, rules: Rules) => Done | null>> = {
  fire: (state, plot, _, rules) => {
    if (!homeOf(state, plot).society.businesses.some((b) => b.id === plot.target.id)) return null;
    return bringAbout(state, { kind: 'disaster', businessId: plot.target.id, cause: 'fire', note: 'some say it was set' }, rules);
  },
  granary: (state, plot, deed, rules) => {
    const { state: next, incidents } = bringAbout(state, { kind: 'granary-loss', settlementId: plot.settlementId, share: deed.share }, rules);
    const { name } = homeOf(state, plot);
    return { state: next, incidents: [{ ...incidents[0], kind: 'granary-raided', message: `The granary of ${name} was broken open and ${fixed(Number(incidents[0].facts?.rationsLost))} rations carried off` }] };
  },
  bandits: (state, plot, deed, rules) => {
    const route = state.trade.routes.find((r) => r.settlementId === plot.settlementId);
    return route ? bringAbout(state, { kind: 'bandit-surge', routeId: route.id, bandits: deed.bandits, note: 'they seem to know when caravans leave' }, rules) : null;
  },
  theft: (state, plot, deed) => plunder(state, plot, deed.share, (coins, town) => ({
    kind: 'treasury-robbed', message: `${coins} coins were found missing from the treasury of ${town.name}`
  })),
  uprising: (state, plot, deed) => plunder(state, plot, deed.share, (coins, town) => ({
    kind: 'uprising', message: `The people of ${town.name} rose against their council and shared out ${coins} coins`
  })),
  killing: (state, plot, _, rules) => {
    const m = monthNow(state, rules);
    const victim = m.people.get(plot.target.id);
    const town = state.settlements.find((s) => s.settlementId === victim?.settlementId);
    if (!victim?.alive || victim.journeyId || !town) return null;
    bury(victim, m, false, { told: `${victim.name} ${victim.family} was found slain in ${town.name}`, cause: 'killed by an unknown hand' });
    const smaller = without(town, victim, m.day, rules);
    unseat(m, [smaller]);
    return { state: { ...withTown(state, smaller), cast: m.result({ deaths: state.cast.deaths + 1 }) }, incidents: m.incidents };
  }
};
