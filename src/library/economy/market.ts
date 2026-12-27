/**
 * Markets, once a month. Members sell what they hold above their target and buy what they lack, as far as their
 * treasury, this month's sales and their credit allow, food first. Everything travels by caravan unless the member
 * is the market town itself. Scarce stock is shared alike, and prices follow stock against demand.
 */
import { add, sorted } from '../numeric/collections';
import { round, sum, sumOf } from '../numeric/python';
import type { Caravan, Goods, Market, MarketGood, SettlementEconomy, Trade } from '../simulation/types';
import type { Rules, Settings } from '../world/types';
import { EPS, monthlyUse, r4 } from './production';

export interface Member {
  readonly settlementId: string;
  readonly name: string;
  readonly population: number;
  readonly ratios: ReadonlyMap<string, number>;
  readonly rationMultiplier: number;
  econ: SettlementEconomy;
}

export const worth = (goods: Goods, prices: Goods): number => sum(Object.entries(goods).map(([g, u]) => u * prices[g]));

export function createCaravan(
  fields: Pick<Caravan, 'id' | 'kind' | 'marketId' | 'fromId' | 'fromName' | 'toId' | 'toName' | 'cargo' | 'value' | 'departDay' | 'arriveDay'> & Partial<Caravan>
): Caravan {
  return {
    routeId: null, traderId: null, traderName: null, guards: 0, lost: {}, smuggled: 0, caught: false,
    repositioning: false, carrierId: null, delayDays: 0, delayReason: null, news: [], ...fields
  };
}

function targetsOf(m: Member, rules: Rules): Map<string, number> {
  const { settlement, food } = rules.economy;
  const out = new Map([...monthlyUse(m.econ, m.population, m.ratios)].map(([g, u]) => [g, u * settlement.targetMonths]));
  out.set(food.good, m.population * rules.society.needs.rationsPerPersonDay * m.rationMultiplier * food.granary.targetDays);
  return out;
}

/** What can be paid for: food first, then everything else cut alike. */
function affordable(want: Record<string, number>, prices: Goods, budget: number, food: string): Record<string, number> {
  if (worth(want, prices) <= budget) return want;
  const out: Record<string, number> = {};
  let left = budget;
  if (food in want) {
    out[food] = Math.min(want[food], Math.max(0, left) / prices[food]);
    left -= out[food] * prices[food];
  }
  const others = Object.keys(want).filter((g) => g !== food);
  const rest = sum(others.map((g) => want[g] * prices[g]));
  const scale = rest > EPS ? Math.min(1, Math.max(0, left) / rest) : 0;
  for (const g of others) out[g] = want[g] * scale;
  return Object.fromEntries(Object.entries(out).filter(([, u]) => u > EPS));
}

function newPrice(good: MarketGood, demand: number, stock: number, config: Settings): number {
  const wanted = demand * config.targetMonths;
  const [low, high] = config.priceBounds;
  const factor = wanted > EPS
    ? Math.min(high, Math.max(low, (wanted / Math.max(stock, EPS)) ** config.priceElasticity))
    : stock > EPS ? low : 1;
  return round(Math.max(good.basePrice * low, good.price + config.priceSmoothing * (good.basePrice * factor - good.price)), 6);
}

export class Clearing {
  /** Caravans that leave this month. */
  public readonly caravans: Caravan[] = [];
  /** Goods that came into the scenario from outside, less what left it. */
  public readonly outside = new Map<string, number>();
  public seq: number;

  public constructor(trade: Trade, private readonly day: number, private readonly rules: Rules) {
    this.seq = trade.caravanSeq;
  }

  private send(kind: Caravan['kind'], market: Market, m: Member, cargo: Goods, prices: Goods): void {
    this.seq += 1;
    const here = { id: m.settlementId, name: m.name };
    const centre = { id: market.centerSettlementId, name: market.centerName };
    const [from, to] = kind === 'sale' ? [here, centre] : [centre, here];
    this.caravans.push(createCaravan({
      id: `caravan:${this.seq}`,
      kind,
      marketId: market.marketId,
      fromId: from.id,
      fromName: from.name,
      toId: to.id,
      toName: to.name,
      cargo,
      value: round(worth(cargo, prices), 2),
      departDay: this.day,
      arriveDay: this.day + m.econ.travelDays
    }));
  }

  /** Clears one market and leaves every member with its new economy. */
  public clear(market: Market, members: readonly Member[]): Market {
    const config = this.rules.economy.market;
    const names = Object.keys(market.goods);
    const prices = Object.fromEntries(names.map((g) => [g, market.goods[g].price]));
    const stock = new Map(names.map((g) => [g, market.goods[g].stock]));
    const supplied = new Map<string, number>();
    const plans = members.map((m) => {
      const target = targetsOf(m, this.rules);
      const inventory: Record<string, number> = { ...m.econ.inventory };
      const sale: Record<string, number> = {};
      let want: Record<string, number> = {};
      for (const g of names) {
        const have = inventory[g] ?? 0;
        const keep = target.get(g) ?? 0;
        if (have - keep > EPS) {
          sale[g] = r4(have - keep);
          inventory[g] = r4(have - sale[g]);
        } else if (keep - have > EPS) {
          want[g] = keep - have;
        }
      }
      want = affordable(want, prices, m.econ.treasury + config.credit + worth(sale, prices), this.rules.economy.food.good);
      if (Object.keys(sale).length > 0) {
        if (m.econ.travelDays === 0) {
          for (const [g, u] of Object.entries(sale)) {
            add(stock, g, u);
            add(supplied, g, u);
          }
        } else {
          this.send('sale', market, m, sale, prices);
        }
      }
      return { member: m, inventory, sale, want, bought: {} as Record<string, number> };
    });

    const goods: Record<string, MarketGood> = {};
    const elastic = config.outsideElasticity;
    for (const g of names) {
      const row = market.goods[g];
      const relative = row.price / row.basePrice;
      const supply = row.outsideSupply * relative ** elastic.supply;
      const outsideDemand = row.outsideDemand * relative ** -elastic.demand;
      add(stock, g, supply);
      add(supplied, g, supply);
      let have = stock.get(g) as number;
      const demand = sumOf(plans, (p) => p.want[g] ?? 0) + outsideDemand;
      const share = demand > EPS ? Math.min(1, have / demand) : 0;
      for (const plan of plans) {
        const units = r4((plan.want[g] ?? 0) * share);
        if (units <= EPS) continue;
        plan.bought[g] = units;
        have -= units;
      }
      const taken = Math.min(have, outsideDemand * share);
      have -= taken;
      const left = Math.max(0, have - config.maxStockMonths * demand);
      have -= left;
      add(this.outside, g, supply - taken - left);
      goods[g] = {
        ...row,
        stock: r4(Math.max(0, have)),
        demand: r4(demand),
        supplied: r4(supplied.get(g) ?? 0),
        left: r4(left),
        price: newPrice(row, demand, have, config)
      };
    }

    for (const { member, inventory, sale, bought } of plans) {
      if (Object.keys(bought).length > 0) {
        if (member.econ.travelDays === 0) {
          for (const [g, u] of Object.entries(bought)) inventory[g] = r4((inventory[g] ?? 0) + u);
        } else {
          this.send('purchase', market, member, bought, prices);
        }
      }
      const balance = worth(sale, prices) - worth(bought, prices);
      member.econ = {
        ...member.econ,
        inventory,
        sold: sale,
        bought,
        tradeBalance: round(balance, 2),
        treasury: round(member.econ.treasury + balance, 2)
      };
    }
    const point = { day: this.day, prices: Object.fromEntries(sorted(names).map((g) => [g, goods[g].price])) };
    return { ...market, goods, priceHistory: [...market.priceHistory, point].slice(-config.maxPricePoints) };
  }
}
