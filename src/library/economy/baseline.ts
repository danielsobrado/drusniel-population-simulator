/** The economy at the start: what the map records of every town, and the markets they trade in. */
import { add, sorted } from '../numeric/collections';
import { round, sumOf } from '../numeric/python';
import { initialFinances } from '../simulation/finance';
import type { Market, MarketGood, SettlementEconomy, Society, Trade } from '../simulation/types';
import { settlementId } from '../world/ids';
import type { WorldModel } from '../world/model';
import { RoutePlanner } from '../world/paths';
import type { Rules, TownRecord } from '../world/types';
import { hinterlandOf } from './geography';
import { foodFlows, monthlyUse, r4, staffing } from './production';
import { initialRoads } from './roads';
import { MapEconomy } from './sources';

export interface BaselineTown {
  readonly record: TownRecord;
  readonly population: number;
  readonly society: Society;
  /** How much its people eat, against a human. */
  readonly rationMultiplier: number;
}

const marketGood = (price: number, stock: number, outsideSupply = 0, outsideDemand = 0): MarketGood =>
  ({ basePrice: price, price, stock, outsideSupply, outsideDemand, demand: 0, supplied: 0, left: 0 });

export function initialEconomy(world: WorldModel, towns: readonly BaselineTown[], rules: Rules, seed: number): { econs: SettlementEconomy[]; trade: Trade } {
  const config = rules.economy;
  const rations: string = config.food.good;
  const source = new MapEconomy(world);
  const planner = new RoutePlanner(world, { ...rules.simulation.travel, ...config.caravans });
  const centres = new Map<number, TownRecord>();
  const econs = towns.map(({ record, population, society, rationMultiplier }): SettlementEconomy => {
    const production = source.production(record.sourceId, society.businesses);
    let marketId = source.marketOf(record.sourceId);
    const centre = marketId === null ? undefined : world.towns.get(settlementId(source.markets.get(marketId)?.centerBurgId));
    const path = centre && centre.id !== record.id ? planner.route(record, centre, { offRoad: true }) : null;
    if (!centre || (centre.id !== record.id && !path)) marketId = null;
    else centres.set(marketId as number, centre);
    const rural = hinterlandOf(world, record, config.food.hinterlandRadiusPx);
    const econ: SettlementEconomy = {
      marketId,
      settlementClass: record.class,
      travelDays: path?.days ?? 0,
      baselinePopulation: record.population,
      inventory: {},
      production,
      consumption: source.consumption(record.sourceId, production),
      bought: {},
      sold: {},
      shortages: [],
      food: { ruralPopulation: rural.people, hinterlandCells: rural.cells, local: 0, hinterland: 0, eaten: 0, wanted: 0, security: 1, selfSufficiency: 1, yieldFactor: 1, spoiled: 0 },
      finances: initialFinances(sumOf(society.households, (h) => h.households), config.householdFinances ?? {}),
      treasury: Number(source.burg(record.sourceId).treasury ?? 0),
      tradeBalance: 0,
      taxPaid: 0,
      escortCost: 0,
      lostToBandits: 0,
      businessSeq: 0,
      opened: 0,
      closed: 0
    };
    const { local, hinterland, wanted } = foodFlows(econ, society, population, rules, rationMultiplier);
    const stock = new Map([...monthlyUse(econ, population, staffing(society))].map(([g, u]) => [g, r4(u * config.settlement.targetMonths)]));
    stock.set(rations, round((wanted / rules.simulation.calendar.daysPerMonth) * config.food.granary.initialDays));
    return {
      ...econ,
      inventory: Object.fromEntries(sorted(stock.keys()).map((g) => [g, stock.get(g) as number])),
      food: { ...econ.food, local, hinterland, eaten: wanted, wanted, selfSufficiency: wanted ? round((local + hinterland) / wanted, 4) : 1 }
    };
  });

  const scoped = new Set(towns.map((t) => t.record.sourceId));
  const markets = sorted(centres.keys()).map((marketId): Market => {
    const members = towns.map((town, i) => ({ town, econ: econs[i] })).filter(({ econ }) => econ.marketId === marketId);
    const goods = new Set<string>();
    for (const { econ } of members) {
      for (const line of econ.production) [line.good, ...Object.keys(line.inputs)].forEach((g) => goods.add(g));
      Object.keys(econ.consumption).forEach((g) => goods.add(g));
    }
    const flows = source.outsideFlows(marketId, scoped, goods);
    // What members must buy each month: their use beyond their own output.
    const net = new Map<string, number>();
    for (const { town, econ } of members) {
      const made = new Map(econ.production.map((line) => [line.good, line.units]));
      for (const [g, units] of monthlyUse(econ, town.population, staffing(town.society))) add(net, g, Math.max(0, units - (made.get(g) ?? 0)));
    }
    const priced: Record<string, MarketGood> = {};
    for (const g of sorted(goods)) {
      const [price, recorded] = source.marketGood(marketId, g);
      const [supply, demand] = flows.get(g) as [number, number];
      // The map's stock is a moment's; to start below the market's target would open on a jump in prices.
      priced[g] = marketGood(price, Math.max(recorded, r4((demand + (net.get(g) ?? 0)) * config.market.targetMonths)), supply, demand);
    }
    const daily = sumOf(members, ({ town }) => town.population * town.rationMultiplier * rules.society.needs.rationsPerPersonDay);
    priced[rations] = marketGood(config.food.basePrice / config.food.priceUnit, round(daily * config.market.initialRationDays));
    const centre = centres.get(marketId) as TownRecord;
    return {
      marketId,
      centerSettlementId: centre.id,
      centerName: centre.name,
      centerInScope: scoped.has(centre.sourceId),
      goods: priced,
      priceHistory: [{ day: 0, prices: Object.fromEntries(Object.entries(priced).map(([g, m]) => [g, m.price])) }],
      taxRates: {},
      taxRevenue: 0
    };
  });
  const roads = initialRoads(world, source, towns.map((t, i) => [t.record, econs[i]] as const), markets, seed, config, planner);
  return { econs, trade: { ...roads, caravans: [], delivered: [], caravanSeq: 0, traderSeq: roads.traders.length } };
}
