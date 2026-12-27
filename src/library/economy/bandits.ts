/**
 * Bands of bandits, one to a road. They take on people without work, more when there is hunger or rich loot, lose
 * men to patrols and desertion, and sell last month's loot at the market.
 */
import { add, indexBy, mapValues } from '../numeric/collections';
import { count, round, sumOf } from '../numeric/python';
import { Random } from '../numeric/random';
import type { Market, Route, SettlementState } from '../simulation/types';
import type { Settings } from '../world/types';

/** The `lair` of a road whose whole band has names. */
export const CAMP = "outlaws' camp";

function draw(random: Random, expected: number): number {
  const whole = Math.floor(expected);
  return whole + (random.random() < expected - whole ? 1 : 0);
}

/** Loot taken last month reaches the market as supply. */
export function fence(routes: readonly Route[], markets: readonly Market[]): { routes: Route[]; markets: Market[] } {
  const stock = new Map(markets.map((m) => [m.marketId, new Map(Object.entries(m.goods).map(([g, row]) => [g, row.stock]))]));
  for (const r of routes) {
    for (const [g, units] of Object.entries(r.loot)) add(stock.get(r.marketId) as Map<string, number>, g, units);
  }
  return {
    markets: markets.map((m) => ({ ...m, goods: mapValues(m.goods, (row, g) => ({ ...row, stock: round(stock.get(m.marketId)?.get(g) ?? 0, 4) })) })),
    routes: routes.map((r) => (Object.keys(r.loot).length > 0 ? { ...r, loot: {} } : r))
  };
}

export const guardsIn = (town: SettlementState): number => sumOf(town.society.businesses.filter((b) => b.sector === 'security'), (b) => b.filled);

export function updateBands(
  routes: readonly Route[],
  towns: ReadonlyMap<string, SettlementState>,
  markets: readonly Market[],
  loot: ReadonlyMap<string, number>,
  seed: number,
  day: number,
  config: Settings
): Route[] {
  const b = config.bandits;
  const byId = indexBy(markets, (m) => m.marketId);
  return routes.map((r): Route => {
    const random = new Random(`${seed}:${day}:${r.id}`);
    const home = towns.get(r.settlementId) as SettlementState;
    const centre = towns.get(byId.get(r.marketId)?.centerSettlementId ?? '');
    const roads = count(routes, (o) => o.marketId === r.marketId);
    const idle = home.society.employment.unemployed + (centre ? Math.floor(centre.society.employment.unemployed / roads) : 0);
    const hunger = Math.max(0, 1 - home.economy.food.security);
    const want = Math.max(0, 1 - home.economy.finances.foodAccess);
    const pressure = 1 + b.hungerRecruitment * hunger + (b.affordabilityRecruitment ?? 0) * want;
    const recruits = draw(random, idle * b.recruitPerUnemployed * pressure + b.lootRecruitment * (loot.get(r.id) ?? 0));
    const guards = guardsIn(home) + (centre ? guardsIn(centre) : 0);
    let hazard = Math.min(b.maxPatrolShare, b.patrolPerSecurityWorker * guards) + b.desertion;
    if (r.lair === CAMP) hazard = Math.min(hazard, config.camps.lost);
    const removed = Math.min(r.bandits, draw(random, r.bandits * hazard));
    // A band is never larger than the idle people it comes from, beyond those of an old lair.
    let bandits = Math.max(r.floor, Math.min(r.bandits + recruits - removed, r.floor + idle));
    if (r.lair === CAMP) bandits = Math.min(bandits, config.camps.band[1]);
    return { ...r, bandits, recruits, removed, raidChance: round(1 - Math.exp(-b.raidPerBanditDay * bandits * r.days), 4) };
  });
}
