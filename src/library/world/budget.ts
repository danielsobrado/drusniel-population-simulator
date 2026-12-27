/**
 * How many people of a town have a name and a life of their own:
 *   1. every town gets the least of its class;
 *   2. the rest is shared by sqrt(population) * importance;
 *   3. shares beyond the most of a class are capped and what is over is shared again;
 *   4. remainders go to the largest fractions, ties by source id.
 */
import { SimulatorError } from '../errors';
import { sortBy } from '../numeric/collections';
import { count, round, sumOf } from '../numeric/python';
import type { Settings, TownRecord } from './types';

const EPSILON = 1e-9;

export interface Allocation {
  readonly settlementId: string;
  readonly sourceId: number;
  readonly npcs: number;
  readonly min: number;
  readonly max: number;
  readonly weight: number;
}

export interface NamedBudget {
  readonly target: number;
  readonly allocated: number;
  readonly feasible: boolean;
  readonly reason: string | null;
  readonly minimumTotal: number;
  readonly maximumTotal: number;
  readonly eligibleSettlements: number;
  readonly settlementsAtMaximum: number;
  readonly settlementsAtMinimum: number;
  readonly allocations: readonly Allocation[];
}

interface Entry {
  readonly sourceId: number;
  readonly id: string;
  readonly min: number;
  readonly max: number;
  readonly weight: number;
}

function importanceOf(town: TownRecord, importance: Settings): number {
  let factor = 1;
  if (town.capital) factor *= importance.capital ?? 1;
  if (town.port) factor *= importance.port ?? 1;
  if (town.economy.marketCenter) factor *= importance.marketCenter ?? 1;
  return factor;
}

function distribute(entries: Entry[], slots: number): Map<number, number> {
  const share = new Map(entries.map((e) => [e.sourceId, 0]));
  let open = entries.filter((e) => e.max > e.min && e.weight > 0);
  let remaining = slots;
  while (remaining > 0 && open.length > 0) {
    const total = sumOf(open, (e) => e.weight);
    const capped = open.filter((e) => e.min + (remaining * e.weight) / total >= e.max);
    if (capped.length === 0) {
      for (const e of open) share.set(e.sourceId, (remaining * e.weight) / total);
      break;
    }
    for (const e of capped) {
      share.set(e.sourceId, e.max - e.min);
      remaining -= e.max - e.min;
    }
    open = open.filter((e) => !capped.includes(e));
  }
  const of = (e: Entry): number => share.get(e.sourceId) as number;
  const counts = new Map(entries.map((e) => [e.sourceId, e.min + Math.floor(of(e) + EPSILON)]));
  const at = (e: Entry): number => counts.get(e.sourceId) as number;
  let left = slots - sumOf(entries, (e) => at(e) - e.min);
  const byFraction = sortBy(entries.filter((e) => at(e) < e.max), (e) => [-(of(e) - Math.floor(of(e) + EPSILON)), e.sourceId]);
  for (const e of byFraction) {
    if (left <= 0) break;
    counts.set(e.sourceId, at(e) + 1);
    left -= 1;
  }
  return counts;
}

export function allocateNamedPeople(towns: readonly TownRecord[], config: Settings): NamedBudget {
  const { target, ranges, importance = {}, minimumEligiblePopulation = 1 } = config;
  const entries = sortBy(
    towns.filter((s) => s.population >= minimumEligiblePopulation).map((s): Entry => {
      const range = ranges[s.class];
      if (!range) throw new SimulatorError('invalid_config', `No range of named people configured for class ${s.class}`);
      return {
        sourceId: s.sourceId,
        id: s.id,
        min: range.min,
        max: range.max,
        weight: Math.sqrt(s.population) * importanceOf(s, importance)
      };
    }),
    (e) => e.sourceId
  );
  const minimumTotal = sumOf(entries, (e) => e.min);
  const maximumTotal = sumOf(entries, (e) => e.max);
  let reason: string | null = null;
  let counts: Map<number, number>;
  if (target < minimumTotal) {
    reason = `Target ${target} is below the ${minimumTotal} people that class minimums require across ${entries.length} settlements; every settlement stays at its minimum.`;
    counts = new Map(entries.map((e) => [e.sourceId, e.min]));
  } else if (target > maximumTotal) {
    reason = `Target ${target} exceeds the ${maximumTotal} people that class maximums allow; ${target - maximumTotal} are not assigned.`;
    counts = new Map(entries.map((e) => [e.sourceId, e.max]));
  } else {
    counts = distribute(entries, target - minimumTotal);
  }
  const allocations = entries.map((e): Allocation => ({
    settlementId: e.id,
    sourceId: e.sourceId,
    npcs: counts.get(e.sourceId) as number,
    min: e.min,
    max: e.max,
    weight: round(e.weight, 4)
  }));
  return {
    target,
    allocated: sumOf(allocations, (a) => a.npcs),
    feasible: reason === null,
    reason,
    minimumTotal,
    maximumTotal,
    eligibleSettlements: entries.length,
    settlementsAtMaximum: count(allocations, (a) => a.npcs === a.max),
    settlementsAtMinimum: count(allocations, (a) => a.npcs === a.min),
    allocations
  };
}
