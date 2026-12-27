/** One month of a town's own economy: it makes, harvests, eats and uses, and notes what was short. */
import { add, sorted } from '../numeric/collections';
import { round, sumOf } from '../numeric/python';
import type { ProductionLine, SettlementEconomy, Society } from '../simulation/types';
import type { Rules } from '../world/types';

export const EPS = 1e-9;
export const r4 = (value: number): number => round(value, 4);

/** Share of posts filled in the businesses that work each good. */
export function staffing(society: Pick<Society, 'businesses'>): Map<string, number> {
  const posts = new Map<string, [number, number]>();
  for (const b of society.businesses) {
    if (!b.good) continue;
    const row = posts.get(b.good) ?? [0, 0];
    posts.set(b.good, [row[0] + b.filled, row[1] + b.staff]);
  }
  return new Map([...posts].filter(([, [, staff]]) => staff).map(([good, [filled, staff]]) => [good, filled / staff]));
}

/** What a town wants each month: for itself by its size, and for its trades by their staff. */
export function monthlyUse(econ: SettlementEconomy, population: number, ratios: ReadonlyMap<string, number>): Map<string, number> {
  const scale = econ.baselinePopulation ? population / econ.baselinePopulation : 0;
  const use = new Map(Object.entries(econ.consumption).map(([g, u]) => [g, u * scale]));
  for (const line of econ.production) {
    for (const [good, units] of Object.entries(line.inputs)) add(use, good, units * (ratios.get(line.good) ?? 1));
  }
  return use;
}

/** Rations grown in town, sent from the country round it, and wanted, in one month. */
export function foodFlows(
  econ: Pick<SettlementEconomy, 'food'>,
  society: Pick<Society, 'businesses'>,
  population: number,
  rules: Rules,
  rationMultiplier = 1,
  harvest = 1
): { local: number; hinterland: number; wanted: number } {
  const days = rules.simulation.calendar.daysPerMonth;
  const { needs } = rules.society;
  const farmers = sumOf(society.businesses.filter((b) => b.sector === 'agriculture'), (b) => b.filled);
  return {
    local: round(farmers * needs.rationsPerFarmWorkerDay * days * harvest),
    hinterland: round(econ.food.ruralPopulation * rules.economy.food.ruralSurplusPerPersonDay * days * harvest),
    wanted: round(population * needs.rationsPerPersonDay * days * rationMultiplier)
  };
}

export function runProduction(
  econ: SettlementEconomy,
  society: Society,
  population: number,
  rules: Rules,
  rationMultiplier: number,
  harvest: number
): { econ: SettlementEconomy; flow: Map<string, number> } {
  const rations: string = rules.economy.food.good;
  const stock = new Map(Object.entries(econ.inventory));
  const have = (good: string): number => stock.get(good) ?? 0;
  const flow = new Map<string, number>();
  const wanted = new Map<string, number>();
  const got = new Map<string, number>();
  const take = (good: string, units: number): void => {
    stock.set(good, have(good) - units);
    add(flow, good, -units);
  };
  const gain = (good: string, units: number): void => {
    stock.set(good, have(good) + units);
    add(flow, good, units);
  };
  const ratios = staffing(society);
  const production = econ.production.map((line): ProductionLine => {
    const target = line.units * (ratios.get(line.good) ?? 1);
    let limitedBy = target < line.units - EPS ? 'staff' : null;
    let share = 1;
    for (const good of sorted(Object.keys(line.inputs))) {
      const need = line.units ? (line.inputs[good] * target) / line.units : 0;
      add(wanted, good, need);
      if (need > EPS && have(good) < need * share) {
        share = have(good) / need;
        limitedBy = good;
      }
    }
    const out = target * share;
    for (const [good, units] of Object.entries(line.inputs)) {
      const use = line.units ? Math.min(have(good), (units * out) / line.units) : 0;
      take(good, use);
      add(got, good, use);
    }
    gain(line.good, out);
    return { ...line, produced: r4(out), limitedBy };
  });

  const agriculture = rules.economy.agriculture ?? {};
  const seasonal = agriculture.enabled ? harvest : 1;
  const spoiled = Math.min(have(rations), r4(have(rations) * (agriculture.granarySpoilagePerMonth ?? 0)));
  take(rations, spoiled);
  const food = foodFlows(econ, society, population, rules, rationMultiplier, seasonal);
  gain(rations, food.local + food.hinterland);
  const scale = econ.baselinePopulation ? population / econ.baselinePopulation : 0;
  const uses: [string, number][] = [...Object.entries(econ.consumption).map(([g, u]): [string, number] => [g, u * scale]), [rations, food.wanted]];
  for (const [good, units] of uses) {
    const used = Math.min(units, have(good));
    take(good, used);
    add(got, good, used);
    add(wanted, good, units);
  }
  const { threshold } = rules.economy.shortage;
  const shortages = sorted(wanted.keys())
    .filter((g) => (wanted.get(g) as number) > EPS && (got.get(g) ?? 0) / (wanted.get(g) as number) < threshold)
    .map((g) => ({ good: g, wanted: r4(wanted.get(g) as number), obtained: r4(got.get(g) ?? 0) }));
  const eaten = round(got.get(rations) ?? 0);
  return {
    flow,
    econ: {
      ...econ,
      inventory: Object.fromEntries(sorted(stock.keys()).map((g) => [g, r4(have(g))])),
      production,
      shortages,
      food: {
        ...econ.food,
        local: food.local,
        hinterland: food.hinterland,
        eaten,
        wanted: food.wanted,
        yieldFactor: seasonal,
        spoiled,
        security: food.wanted ? round(eaten / food.wanted, 4) : 1,
        selfSufficiency: food.wanted ? round((food.local + food.hinterland) / food.wanted, 4) : 1
      }
    }
  };
}
