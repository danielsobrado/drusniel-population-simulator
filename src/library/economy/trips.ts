/**
 * This month's caravans on the road. What a town sells and what it brings back is one trip, led by one of its
 * caravan masters. Their character decides on the escort (caution, less for greed) and on how much cargo is hidden
 * from the market's tax (greed against honesty). Bandits may rob them on the way, and guards search them at the gate.
 */
import { minBy, sortBy } from '../numeric/collections';
import { fixed, round, sum, sumOf } from '../numeric/python';
import { Random } from '../numeric/random';
import { routeDelay } from '../simulation/travelConditions';
import type { Caravan, Goods, Incident, Market, Route, SettlementEconomy, Trader } from '../simulation/types';
import type { Settings } from '../world/types';
import { createCaravan, worth } from './market';
import { r4 } from './production';
import { createTrader } from './roads';

export interface TripContext {
  readonly seed: number;
  readonly day: number;
  readonly config: Settings;
  readonly travel: Settings;
  readonly markets: ReadonlyMap<number, Market>;
  readonly econs: Map<string, SettlementEconomy>;
  /** Posts filled in the companies of caravan guards, by town. */
  readonly escorts: ReadonlyMap<string, number>;
  readonly safety: ReadonlyMap<string, number>;
  readonly routes: Map<string, Route>;
  readonly tax: Map<number, number>;
  readonly incidents: Incident[];
  traders: Trader[];
  traderSeq: number;
}

interface Owed {
  readonly tax: number;
  readonly confiscated: number;
  readonly fine: number;
  readonly evaded: number;
}

const pricesOf = (market: Market): Goods => Object.fromEntries(Object.entries(market.goods).map(([g, row]) => [g, row.price]));

function charge(ctx: TripContext, id: string, amount: number, extra: Partial<Record<'taxPaid' | 'escortCost' | 'lostToBandits', number>> = {}): void {
  const e = ctx.econs.get(id) as SettlementEconomy;
  const changes: Record<string, number> = { treasury: round(e.treasury - amount, 2), tradeBalance: round(e.tradeBalance - amount, 2) };
  for (const [key, value] of Object.entries(extra)) changes[key] = round(e[key as 'taxPaid'] + value, 2);
  ctx.econs.set(id, { ...e, ...changes });
}

/** Work is shared by reputation: the next trip goes to whoever has the fewest for their standing. */
function pickTrader(ctx: TripContext, route: Route): Trader {
  const crew = ctx.traders.filter((t) => t.active && t.routeId === route.id);
  const free = crew.filter((t) => t.busyUntil <= ctx.day);
  return (free.length > 0
    ? minBy(free, (t) => [t.scorecard.trips / Math.max(5, t.scorecard.reputation), t.id])
    : minBy(crew, (t) => [t.busyUntil, t.id])) as Trader;
}

function raid(ctx: TripContext, route: Route, caravan: Caravan, guards: number, prices: Goods): [Caravan, number] {
  const b = ctx.config.bandits;
  const chance = 1 - Math.exp((-b.raidPerBanditDay * route.bandits * route.days) / (1 + b.guardDeterrence * guards));
  if (!route.bandits || new Random(`${ctx.seed}:${caravan.id}:road`).random() >= chance) return [caravan, 0];
  const share = (b.lootShare * route.bandits) / (route.bandits + b.guardStrength * guards);
  const lost: Record<string, number> = {};
  for (const [g, u] of Object.entries(caravan.cargo)) if (u * share > 1e-4) lost[g] = r4(u * share);
  const loot: Record<string, number> = { ...route.loot };
  for (const [g, u] of Object.entries(lost)) loot[g] = r4((loot[g] ?? 0) + u);
  const value = worth(lost, prices);
  ctx.routes.set(route.id, { ...route, loot, raids: route.raids + 1, lootValue: round(route.lootValue + value, 2) });
  const cargo = Object.fromEntries(Object.entries(caravan.cargo).map(([g, u]) => [g, r4(u - (lost[g] ?? 0))]));
  return [{ ...caravan, cargo, lost, value: round(worth(cargo, prices), 2) }, value];
}

/** Tax on what is sold, and what becomes of hidden cargo. */
function gate(ctx: TripContext, trader: Trader, caravan: Caravan, market: Market): [Caravan, Owed] {
  const s = ctx.config.smuggling;
  const t = ctx.config.traders;
  const p = trader.personality;
  const prices = pricesOf(market);
  const tax = sum(Object.entries(caravan.cargo).map(([g, u]) => u * prices[g] * (market.taxRates[g] ?? s.defaultTaxRate)));
  const safety = Math.min(1.5, ctx.safety.get(market.centerSettlementId) ?? 1);
  const debt = t.debtPressure * Math.min(1, Math.max(0, -trader.purse) / t.debtScale);
  const wish = (p.greed - p.honesty) * 1.5 + debt - p.caution * s.inspection * safety;
  const hidden = Math.max(0, Math.min(s.maxHidden, wish)) * s.learning ** trader.scorecard.caught;
  if (hidden <= 0.01) return [caravan, { tax, confiscated: 0, fine: 0, evaded: 0 }];
  const caught = new Random(`${ctx.seed}:${caravan.id}:gate`).random() < s.inspection * safety * Math.sqrt(hidden);
  const smuggled = worth(caravan.cargo, prices) * hidden;
  const evaded = tax * hidden;
  const after = { ...caravan, smuggled: round(smuggled, 2), caught };
  return caught
    ? [after, { tax: tax - evaded, confiscated: smuggled, fine: evaded * s.fineMultiplier, evaded: 0 }]
    : [after, { tax, confiscated: 0, fine: 0, evaded }];
}

/** A master of too low a reputation is let go, and the next name of the road takes over. */
function replaceTrader(ctx: TripContext, trader: Trader, route: Route): void {
  ctx.traders = ctx.traders.map((t) => (t.id === trader.id ? { ...t, active: false, dismissedDay: ctx.day } : t));
  ctx.traderSeq += 1;
  const [name = `Trader ${ctx.traderSeq}`, ...reserve] = route.reserve;
  ctx.routes.set(route.id, { ...route, reserve });
  const { settlementId, settlementName, scorecard } = trader;
  ctx.traders.push(createTrader(
    { id: `npc:trader:${ctx.traderSeq}`, name, settlementId, settlementName, routeId: route.id },
    new Random(`${ctx.seed}:hire:${ctx.traderSeq}`), ctx.config, ctx.day
  ));
  ctx.incidents.push({
    kind: 'dismissed',
    message: `${trader.name} of ${settlementName} was let go after their reputation fell to ${fixed(scorecard.reputation)}; a new master will be taken on`,
    trader: trader.id,
    settlementId,
    routeId: route.id,
    facts: { reputation: scorecard.reputation, timesCaught: scorecard.caught },
    effects: [{ entityId: trader.id, kind: 'lost-post', severity: 1 }]
  });
}

function schedule(ctx: TripContext, route: Route, caravan: Caravan, departure: number, outboundDelay: number): Caravan {
  const departDay = caravan.kind === 'sale' ? departure : departure + route.days + outboundDelay;
  const disruption = route.path ? routeDelay(route.path, ctx.seed, departDay + Math.max(1, Math.floor(route.days / 2)), ctx.travel) : null;
  const delayDays = disruption?.days ?? 0;
  return { ...caravan, departDay, arriveDay: departDay + route.days + delayDays, delayDays, delayReason: disruption?.kind ?? null };
}

/** The master travels empty when there is freight in only one direction. */
const emptyLeg = (c: Caravan): Caravan => createCaravan({
  id: `${c.id}:empty`,
  kind: c.kind === 'purchase' ? 'sale' : 'purchase',
  marketId: c.marketId,
  fromId: c.toId,
  fromName: c.toName,
  toId: c.fromId,
  toName: c.fromName,
  cargo: {},
  value: 0,
  departDay: c.departDay,
  arriveDay: c.arriveDay,
  repositioning: true
});

export function runTrip(ctx: TripContext, route: Route, caravans: readonly Caravan[]): Caravan[] {
  const { config, day } = ctx;
  const { escorts } = config;
  const market = ctx.markets.get(route.marketId) as Market;
  const prices = pricesOf(market);
  let trader = pickTrader(ctx, route);
  const { personality: p, scorecard: card } = trader;
  const id = route.settlementId;
  const guardsWanted = round(p.caution * (escorts.base + escorts.perBandit * route.bandits) * (1 - 0.5 * p.greed));
  const guards = Math.min(guardsWanted, ctx.escorts.get(id) ?? 0);
  ctx.routes.set(route.id, { ...route, guardsWanted });
  const fee = guards * escorts.feePerGuardDay * 2 * route.days;
  charge(ctx, id, fee, { escortCost: fee });

  const out: Caravan[] = [];
  let lostValue = 0;
  let delivered = 0;
  let owed: Owed = { tax: 0, confiscated: 0, fine: 0, evaded: 0 };
  const departure = Math.max(day, trader.busyUntil);
  const halfWay = Math.max(1, Math.floor(route.days / 2));
  let outboundDelay = 0;
  const legs = caravans.length > 1 ? caravans : [caravans[0], emptyLeg(caravans[0])];
  for (const leg of sortBy(legs, (c) => c.kind !== 'sale')) {
    let caravan = schedule(ctx, route, leg, departure, outboundDelay);
    if (caravan.kind === 'sale') outboundDelay = caravan.delayDays;
    if (caravan.delayDays) {
      ctx.incidents.push({
        kind: 'caravan-delayed',
        precision: 'day',
        day: caravan.departDay + halfWay,
        settlementId: id,
        message: `${trader.name}'s caravan was delayed by ${caravan.delayReason?.replaceAll('-', ' ')}`,
        trader: trader.id,
        routeId: route.id,
        caravanId: caravan.id,
        facts: { cause: caravan.delayReason, delayDays: caravan.delayDays }
      });
    }
    caravan = { ...caravan, routeId: route.id, traderId: trader.id, traderName: trader.name, guards };
    if (!caravan.repositioning) {
      let lost: number;
      [caravan, lost] = raid(ctx, ctx.routes.get(route.id) as Route, caravan, guards, prices);
      lostValue += lost;
      if (caravan.kind === 'sale') {
        charge(ctx, id, lost, { lostToBandits: lost }); // paid when it left, for goods that never arrived
        [caravan, owed] = gate(ctx, trader, caravan, market);
        charge(ctx, id, owed.tax + owed.evaded + owed.confiscated, { taxPaid: owed.tax });
        delivered += worth(caravan.cargo, prices) - owed.confiscated;
      } else {
        const econ = ctx.econs.get(id) as SettlementEconomy;
        ctx.econs.set(id, { ...econ, lostToBandits: round(econ.lostToBandits + lost, 2) });
        delivered += worth(caravan.cargo, prices);
      }
    }
    out.push(caravan);
  }
  const revenue = owed.tax + owed.fine + owed.confiscated;
  ctx.tax.set(market.marketId, (ctx.tax.get(market.marketId) ?? 0) + owed.tax + owed.fine + owed.confiscated);
  if (ctx.econs.has(market.centerSettlementId)) charge(ctx, market.centerSettlementId, -revenue);
  const commission = config.traders.commission * delivered;
  charge(ctx, id, commission);

  const rep = config.traders.reputation;
  const caught = out.some((c) => c.caught);
  let reputation = card.reputation + (caught ? rep.caught : 0) + (lostValue ? rep.raided : 0);
  reputation += !caught && !lostValue ? rep.safeTrip : 0;
  trader = {
    ...trader,
    scorecard: {
      ...card,
      trips: card.trips + 1,
      valueCarried: round(card.valueCarried + delivered + lostValue, 2),
      commission: round(card.commission + commission, 2),
      taxPaid: round(card.taxPaid + owed.tax, 2),
      taxEvaded: round(card.taxEvaded + owed.evaded, 2),
      smuggled: card.smuggled + Number(out.some((c) => c.smuggled)),
      caught: card.caught + Number(caught),
      fines: round(card.fines + owed.fine, 2),
      raids: card.raids + Number(lostValue > 0),
      lossesValue: round(card.lossesValue + lostValue, 2),
      guardsHired: card.guardsHired + guards,
      reputation: round(Math.max(0, Math.min(100, reputation)), 1)
    },
    busyUntil: Math.max(departure + route.days * 2 + outboundDelay, ...out.map((c) => c.arriveDay)),
    purse: round(trader.purse + commission + owed.evaded - owed.fine, 2)
  };
  ctx.traders = ctx.traders.map((t) => (t.id === trader.id ? trader : t));

  if (lostValue) {
    const [who, way] = route.mode === 'sea' ? ['Pirates', 'sea lane'] : ['Bandits', 'road'];
    const raided = out.filter((c) => Object.keys(c.lost).length > 0);
    const carried = sumOf(out, (c) => c.value) + lostValue;
    ctx.incidents.push({
      kind: 'raid',
      day: Math.min(...raided.map((c) => c.departDay + halfWay)),
      precision: 'day',
      message: `${who}${route.lair ? ` (${route.lair})` : ''} on the ${route.settlementName} ${way} robbed ${trader.name}'s caravan of ${fixed(lostValue, 1)} in goods (${guards} guard${guards === 1 ? '' : 's'})`,
      trader: trader.id,
      value: round(lostValue, 2),
      guards,
      settlementId: id,
      routeId: route.id,
      locationId: route.id,
      caravanId: raided[0]?.id ?? null,
      relatedEntities: raided.map((c) => c.id),
      facts: { cargoLost: round(lostValue, 2), cargoUnit: 'market value', guardsPresent: guards, bandSize: route.bandits, mode: route.mode },
      effects: [
        { entityId: trader.id, kind: 'trade-loss', severity: carried ? round(Math.min(1, lostValue / carried), 3) : 1 },
        { entityId: id, kind: 'goods-lost', severity: 0.1 }
      ]
    });
  }
  if (caught) {
    ctx.incidents.push({
      kind: 'smuggling',
      day: out.find((c) => c.caught)?.arriveDay,
      precision: 'day',
      message: `${trader.name} of ${trader.settlementName} was caught smuggling at ${market.centerName}: goods worth ${fixed(owed.confiscated, 1)} confiscated, fined ${fixed(owed.fine, 1)}`,
      trader: trader.id,
      value: round(owed.confiscated, 2),
      settlementId: market.centerSettlementId,
      routeId: route.id,
      locationId: market.centerSettlementId,
      relatedEntities: out.filter((c) => c.caught).map((c) => c.id),
      facts: { confiscated: round(owed.confiscated, 2), fine: round(owed.fine, 2) },
      effects: [{ entityId: trader.id, kind: 'fined', severity: 0.5 }]
    });
  }
  if (trader.scorecard.reputation < rep.dismissBelow) replaceTrader(ctx, trader, ctx.routes.get(route.id) as Route);
  return out;
}
