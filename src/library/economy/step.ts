/** One month of the economy of every town: caravans arrive, loot is sold, goods are made and used, markets clear and caravans leave. */
import { ConsistencyError } from '../errors';
import { add, groupBy, indexBy, mapValues } from '../numeric/collections';
import { count, round, sumOf } from '../numeric/python';
import { profileKey } from '../peoples/catalog';
import { foodMultiplier } from '../peoples/physiology';
import { financesMonth } from '../simulation/finance';
import { foodNeed } from '../simulation/needs';
import { assembleSociety } from '../simulation/society';
import type { Caravan, EconomySummary, Incident, SettlementEconomy, SettlementState, Society, Trade } from '../simulation/types';
import type { Rules } from '../world/types';
import { fence, updateBands } from './bandits';
import { ESCORTS, resizeEscorts } from './escorts';
import { Clearing, type Member } from './market';
import { runProduction, staffing } from './production';
import { runTrip, type TripContext } from './trips';
import { traderHouseholds, turnover } from './turnover';

const TOLERANCE = 1e-3; // for each stored quantity: stock is kept to four decimals

function totals(econs: Iterable<SettlementEconomy>, trade: Trade): Map<string, number> {
  const total = new Map<string, number>();
  const count = (goods: Readonly<Record<string, number>>): void => {
    for (const g of Object.keys(goods)) add(total, g, goods[g]);
  };
  for (const e of econs) count(e.inventory);
  for (const m of trade.markets) for (const g of Object.keys(m.goods)) add(total, g, m.goods[g].stock);
  for (const c of trade.caravans) count(c.cargo);
  for (const r of trade.routes) count(r.loot);
  return total;
}

/** Caravans due by `day` unload. */
function deliver(trade: Trade, econs: Map<string, SettlementEconomy>, day: number, keep: number): Trade {
  const arrived = trade.caravans.filter((c) => c.arriveDay <= day);
  const extra = new Map<number, Map<string, number>>();
  for (const c of arrived) {
    if (c.kind === 'purchase') {
      const econ = econs.get(c.toId) as SettlementEconomy;
      const inventory: Record<string, number> = { ...econ.inventory };
      for (const [g, u] of Object.entries(c.cargo)) inventory[g] = round((inventory[g] ?? 0) + u, 4);
      econs.set(c.toId, { ...econ, inventory });
    } else {
      const own = extra.get(c.marketId) ?? new Map(Object.entries(trade.markets.find((m) => m.marketId === c.marketId)?.goods ?? {}).map(([g, row]) => [g, row.stock]));
      for (const [g, u] of Object.entries(c.cargo)) add(own, g, u);
      extra.set(c.marketId, own);
    }
  }
  return {
    ...trade,
    markets: trade.markets.map((m) => {
      const own = extra.get(m.marketId);
      return own ? { ...m, goods: mapValues(m.goods, (row, g) => ({ ...row, stock: round(own.get(g) as number, 4) })) } : m;
    }),
    caravans: trade.caravans.filter((c) => c.arriveDay > day),
    delivered: [...trade.delivered, ...arrived].slice(-keep)
  };
}

export function deliverDay(
  settlements: readonly SettlementState[],
  trade: Trade,
  day: number,
  keep: number
): { settlements: readonly SettlementState[]; trade: Trade; arrived: Caravan[] } {
  const arrived = trade.caravans.filter((c) => c.arriveDay <= day);
  if (arrived.length === 0) return { settlements, trade, arrived };
  const econs = new Map(settlements.map((s) => [s.settlementId, s.economy]));
  const after = deliver(trade, econs, day, keep);
  return { settlements: settlements.map((s) => ({ ...s, economy: econs.get(s.settlementId) as SettlementEconomy })), trade: after, arrived };
}

export function withFoodNeed(society: Society, econ: SettlementEconomy, rules: Rules): Society {
  const need = foodNeed(econ.food, econ.inventory[rules.economy.food.good] ?? 0, rules.simulation.calendar.daysPerMonth, rules.society.needs.thresholds);
  return { ...society, needs: [need, ...society.needs.filter((n) => n.id !== 'food')] };
}

/** Masters lead this month's caravans, and the bands on the roads grow or shrink. */
function travelRoads(
  settlements: readonly SettlementState[],
  trade: Trade,
  econs: Map<string, SettlementEconomy>,
  leaving: readonly Caravan[],
  seed: number,
  day: number,
  rules: Rules
): { trade: Trade; led: Caravan[]; incidents: Incident[] } {
  const ctx: TripContext = {
    seed,
    day,
    config: rules.economy,
    travel: rules.simulation.travel ?? {},
    markets: indexBy(trade.markets, (m) => m.marketId),
    econs,
    escorts: new Map(settlements.map((s) => [s.settlementId, sumOf(s.society.businesses.filter((b) => b.kind === ESCORTS), (b) => b.filled)])),
    safety: new Map(settlements.map((s) => [s.settlementId, s.society.needs.find((n) => n.id === 'safety')?.value ?? 1])),
    routes: indexBy(trade.routes, (r) => r.id),
    tax: new Map(),
    incidents: [],
    traders: [...trade.traders],
    traderSeq: trade.traderSeq
  };
  const routeOf = new Map(trade.routes.map((r) => [`${r.settlementId}|${r.marketId}`, r.id]));
  const byRoute = groupBy(leaving, (c) => routeOf.get(`${c.kind === 'sale' ? c.fromId : c.toId}|${c.marketId}`) ?? '');
  const led: Caravan[] = [];
  for (const [routeId, group] of byRoute) {
    const route = ctx.routes.get(routeId);
    led.push(...(route ? runTrip(ctx, route, group) : group));
  }
  const before = new Map(trade.routes.map((r) => [r.id, r.lootValue]));
  const markets = trade.markets.map((m) => ({ ...m, taxRevenue: round(ctx.tax.get(m.marketId) ?? 0, 2) }));
  const routes = [...ctx.routes.values()];
  const towns = new Map(settlements.map((s) => [s.settlementId, { ...s, economy: econs.get(s.settlementId) as SettlementEconomy }]));
  const loot = new Map(routes.map((r) => [r.id, r.lootValue - (before.get(r.id) as number)]));
  return {
    trade: {
      ...trade,
      markets,
      routes: updateBands(routes, towns, markets, loot, seed, day, rules.economy),
      traders: ctx.traders,
      traderSeq: ctx.traderSeq
    },
    led,
    incidents: ctx.incidents
  };
}

export function economyMonth(
  settlements: readonly SettlementState[],
  startTrade: Trade,
  day: number,
  rules: Rules,
  seed: number
): { settlements: SettlementState[]; trade: Trade; incidents: Incident[]; summary: EconomySummary } {
  const config = rules.economy;
  const rations: string = config.food.good;
  const { peoples } = rules;
  const { daysPerMonth } = rules.simulation.calendar;
  const before = totals(settlements.map((s) => s.economy), startTrade);
  let econs = new Map(settlements.map((s) => [s.settlementId, s.economy]));
  let trade = deliver(startTrade, econs, day, config.caravans.maxDelivered);
  trade = { ...trade, ...fence(trade.routes, trade.markets) };
  const flows = new Map<string, number>();
  const hunger = new Map(settlements.map((s) => [s.settlementId, foodMultiplier(peoples.ancestries ?? {}, s.ancestries)]));
  const members = settlements.map((s): Member => {
    const rationMultiplier = hunger.get(s.settlementId) as number;
    const { econ, flow } = runProduction(econs.get(s.settlementId) as SettlementEconomy, s.society, s.population, rules, rationMultiplier, s.climate.yieldFactor);
    for (const [g, u] of flow) add(flows, g, u);
    return { settlementId: s.settlementId, name: s.name, population: s.population, ratios: staffing(s.society), econ, rationMultiplier };
  });

  const clearing = new Clearing(trade, day, rules);
  const byMarket = groupBy(members, (m) => m.econ.marketId);
  const markets = trade.markets.map((market) => clearing.clear(market, byMarket.get(market.marketId) ?? []));
  const onRoad = trade.caravans;
  trade = { ...trade, markets, caravanSeq: clearing.seq };
  econs = new Map(members.map((m) => [m.settlementId, { ...m.econ, taxPaid: 0, escortCost: 0, lostToBandits: 0 }]));
  const roads = travelRoads(settlements, trade, econs, clearing.caravans, seed, day, rules);
  const { led, incidents } = roads;
  trade = { ...roads.trade, caravans: [...onRoad, ...led] };

  const filled = new Map(settlements.flatMap((s) => s.society.businesses.map((b) => [b.id, b.filled] as const)));
  let traders = traderHouseholds(trade.traders, econs, filled, config, rules.simulation.realism?.closeAccounts);
  const priceOf = new Map(markets.filter((m) => rations in m.goods).map((m) => [m.marketId, m.goods[rations].price]));
  const basePrice = config.food.basePrice / config.food.priceUnit;
  const updated = settlements.map((s): SettlementState => {
    let society = resizeEscorts(s, trade.routes, config);
    const restaff = society !== s.society;
    const own = profileKey(s.identity);
    const result = turnover(s, society, econs.get(s.settlementId) as SettlementEconomy, traders, {
      day,
      config,
      closeAccounts: rules.simulation.realism?.closeAccounts,
      labour: rules.society.labour,
      templates: rules.society.businesses,
      preferences: (own && peoples.profiles?.[own]?.preferences) || {}
    });
    ({ society, traders } = result);
    let { econ } = result;
    incidents.push(...result.incidents);
    const { hazard } = s.climate;
    if (hazard && econ.food.yieldFactor < (config.agriculture?.severeHarvestThreshold ?? 0)) {
      incidents.push({
        kind: 'harvest-shortfall',
        day,
        settlementId: s.settlementId,
        message: `${s.name} suffered a poor harvest during ${hazard}`,
        facts: { weather: hazard, yieldFactor: econ.food.yieldFactor, rationsHarvested: econ.food.local + econ.food.hinterland }
      });
    }
    if (restaff || result.changed) society = assembleSociety(society, s.cohorts, rules.society, daysPerMonth);
    const rationPrice = (econ.marketId === null ? undefined : priceOf.get(econ.marketId)) ?? basePrice;
    const finances = financesMonth(econ.finances, {
      households: sumOf(society.households, (h) => h.households),
      population: s.population,
      income: society.employment.wageBillPerMonth,
      rationPrice,
      rationMultiplier: hunger.get(s.settlementId) as number,
      rationsPerPersonDay: rules.society.needs.rationsPerPersonDay,
      days: daysPerMonth
    }, config.householdFinances ?? {});
    if (finances.tiers.length > 0 && finances.hardshipMonths === 2) {
      incidents.push({
        kind: 'household-hardship',
        day,
        settlementId: s.settlementId,
        message: `Families in ${s.name} struggled to afford food for two months`,
        facts: { foodAccess: finances.foodAccess, strugglingHouseholds: finances.strugglingHouseholds, rationPrice }
      });
    } else if (econ.finances.hardshipMonths >= 2 && finances.hardshipMonths === 0) {
      incidents.push({
        kind: 'hardship-relieved',
        day,
        settlementId: s.settlementId,
        message: `Food became more affordable for families in ${s.name}`,
        facts: { foodAccess: finances.foodAccess }
      });
    }
    econ = { ...econ, finances };
    econs.set(s.settlementId, econ);
    return { ...s, economy: econ, society: withFoodNeed(society, econ, rules) };
  });
  trade = { ...trade, traders };

  const after = totals(econs.values(), trade);
  const stored = sumOf(econs.values(), (e) => Object.keys(e.inventory).length) + sumOf(trade.markets, (m) => Object.keys(m.goods).length) + 4;
  for (const g of new Set([...before.keys(), ...after.keys()])) {
    const drift = (after.get(g) ?? 0) - (before.get(g) ?? 0) - (flows.get(g) ?? 0) - (clearing.outside.get(g) ?? 0);
    if (Math.abs(drift) > TOLERANCE * stored) throw new ConsistencyError(`economy month ${day}: ${g} not conserved (drift ${drift.toFixed(4)})`);
  }
  if (updated.some((s) => Object.values(s.economy.inventory).some((u) => u < 0))) throw new ConsistencyError(`economy month ${day}: negative inventory`);
  return {
    settlements: updated,
    trade,
    incidents,
    summary: {
      shortages: sumOf(updated, (s) => s.economy.shortages.length),
      caravans: clearing.caravans.length,
      tradeValue: round(sumOf(led, (c) => c.value), 2),
      foodSecurity: round(updated.reduce((least, s) => Math.min(least, s.economy.food.security), updated.length > 0 ? Infinity : 1), 4),
      bandits: sumOf(trade.routes, (r) => r.bandits),
      raids: count(incidents, (i) => i.kind === 'raid'),
      caught: count(incidents, (i) => i.kind === 'smuggling')
    }
  };
}
