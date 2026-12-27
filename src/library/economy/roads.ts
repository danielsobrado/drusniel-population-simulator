/** Roads, their bandits, and the caravan masters who travel them, at the start of a scenario. */
import { distance, round } from '../numeric/python';
import { Random } from '../numeric/random';
import type { Market, Personality, Route, Scorecard, SettlementEconomy, Trader } from '../simulation/types';
import type { WorldModel } from '../world/model';
import type { RoutePlanner } from '../world/paths';
import type { Settings, TownRecord } from '../world/types';
import { nameGeneratorFor } from './names';
import type { MapEconomy } from './sources';

const RESERVE_NAMES = 8;

/** A band founded by a marker of the map: brigands near either end of a road, pirates anywhere along a sea lane. */
function lairOn(world: WorldModel, mode: Route['mode'], path: readonly (readonly number[])[], config: Settings): { band: number; lair: string | null } {
  const [type, radius] = mode === 'land' ? ['brigands', config.markerRadiusPx] : ['pirates', config.pirateRadiusPx];
  const points = mode === 'sea' ? path : [...path.slice(0, 1), ...path.slice(-1)];
  const marker = (world.document.pack.markers ?? []).find(
    (m: Settings) => m?.type === type && points.some((p) => distance([m.x, m.y], p) <= radius)
  );
  if (!marker) return { band: 0, lair: null };
  const note = (world.document.notes ?? []).find((n: Settings) => n?.id === `marker${marker.i}`);
  return { band: config.markerBand, lair: note?.name || (mode === 'land' ? 'Brigands' : 'Pirates') };
}

export function randomPersonality(random: Random): Personality {
  return { greed: round(random.random(), 2), caution: round(random.random(), 2), honesty: round(random.random(), 2) };
}

const NEW_CARD: Omit<Scorecard, 'reputation'> = {
  trips: 0, valueCarried: 0, commission: 0, taxPaid: 0, taxEvaded: 0, smuggled: 0, caught: 0, fines: 0, raids: 0,
  lossesValue: 0, guardsHired: 0, livingCosts: 0, dividends: 0, invested: 0
};

export function createTrader(
  fields: Pick<Trader, 'id' | 'name' | 'settlementId' | 'settlementName' | 'routeId'>,
  random: Random,
  config: Settings,
  day = 0
): Trader {
  const [low, high] = config.traders.savings;
  const personality = randomPersonality(random);
  const household = { adults: random.choice([1, 2, 2, 2]), children: random.int(0, 4) };
  return {
    ...fields,
    personality,
    household,
    purse: round(random.uniform(low, high), 2),
    scorecard: { ...NEW_CARD, reputation: config.traders.reputation.start },
    owns: [],
    busyUntil: day,
    active: true,
    dismissedDay: null
  };
}

export function initialRoads(
  world: WorldModel,
  source: MapEconomy,
  members: readonly (readonly [TownRecord, SettlementEconomy])[],
  markets: readonly Market[],
  seed: number,
  config: Settings,
  planner: RoutePlanner
): { routes: Route[]; traders: Trader[]; markets: Market[] } {
  const routes: Route[] = [];
  const traders: Trader[] = [];
  for (const [record, econ] of members) {
    const market = markets.find((m) => m.marketId === econ.marketId);
    if (!market || econ.travelDays === 0) continue;
    const path = planner.route(record, world.towns.get(market.centerSettlementId) as TownRecord, { offRoad: true });
    const mode = path && (path.mode === 'sea' || path.mode === 'mixed') ? 'sea' : 'land';
    const { band, lair } = lairOn(world, mode, path?.points ?? [], config.bandits);
    const names = nameGeneratorFor(world.document, source.cultureOf(record.sourceId));
    const random = new Random(`${seed}:road:${record.id}`);
    const route: Route = {
      id: `route:${record.sourceId}:market:${market.marketId}`,
      mode,
      settlementId: record.id,
      settlementName: record.name,
      marketId: market.marketId,
      centerName: market.centerName,
      days: econ.travelDays,
      path,
      bandits: band,
      floor: Math.floor(band / 3),
      lair,
      raidChance: 0,
      guardsWanted: 0,
      recruits: 0,
      removed: 0,
      loot: {},
      raids: 0,
      lootValue: 0,
      reserve: Array.from({ length: RESERVE_NAMES }, () => names.name(random, config.traders.nameLength))
    };
    for (let n = 0; n < config.traders.perRoute; n += 1) {
      const name = names.name(random, config.traders.nameLength);
      const id = `npc:trader:${traders.length + 1}`;
      traders.push(createTrader({ id, name, settlementId: record.id, settlementName: record.name, routeId: route.id }, random, config));
    }
    routes.push(route);
  }
  return { routes, traders, markets: markets.map((m) => ({ ...m, taxRates: source.taxRates(m.marketId) })) };
}
