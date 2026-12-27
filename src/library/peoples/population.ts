/** Shares a town's people out over its races without changing how many there are. */
import { sortBy, sorted } from '../numeric/collections';
import { sum, sumOf } from '../numeric/python';
import { BANDS, totalOf, type Band, type Cohorts } from '../simulation/types';
import type { Settings } from '../world/types';
import { NEUTRAL } from './catalog';

export type Ancestries = Readonly<Record<string, Cohorts>>;

/** Largest-remainder split, so that the bands always add up to the whole. */
export function initialCohorts(population: number, shares: Settings): Cohorts {
  const all = sum(Object.values(shares) as number[]);
  const exact = BANDS.map((band) => (population * shares[band]) / all);
  const counts = exact.map(Math.floor);
  const order = sortBy([0, 1, 2], (i) => [-(exact[i] - counts[i]), i]);
  for (const i of order.slice(0, population - sum(counts))) counts[i] += 1;
  return { children: counts[0], adults: counts[1], elders: counts[2] };
}

export function apportion(total: number, weights: Readonly<Record<string, number>>): Record<string, number> {
  const all = sum(Object.values(weights));
  const quotas = Object.entries(weights).map(([key, value]) => ({ key, quota: all ? (total * value) / all : 0 }));
  const out: Record<string, number> = {};
  for (const { key, quota } of quotas) out[key] = Math.floor(quota);
  if (!all) return out;
  const left = total - sum(Object.values(out));
  for (const { key } of sortBy(quotas, (q) => [out[q.key] - q.quota, q.key]).slice(0, left)) out[key] += 1;
  return out;
}

export function combined(cohorts: Ancestries): Cohorts {
  const all = Object.values(cohorts);
  return { children: sumOf(all, (c) => c.children), adults: sumOf(all, (c) => c.adults), elders: sumOf(all, (c) => c.elders) };
}

export function initialAncestries(
  population: number,
  weights: Readonly<Record<string, number>>,
  ancestries: Settings,
  demography: Settings
): Record<string, Cohorts> {
  const present = sorted(Object.keys(weights)).filter((key) => weights[key] > 0);
  const out: Record<string, Cohorts> = {};
  if (Object.keys(weights).some((key) => ancestries[key]?.initialShares)) {
    const sizes = apportion(population, weights);
    for (const key of present) out[key] = initialCohorts(sizes[key], ancestries[key]?.initialShares ?? demography.initialShares);
    return out;
  }
  const whole = initialCohorts(population, demography.initialShares);
  const splits = Object.fromEntries(BANDS.map((band) => [band, apportion(whole[band], weights)]));
  for (const key of present) out[key] = { children: splits.children[key], adults: splits.adults[key], elders: splits.elders[key] };
  return out;
}

const BAND_OF: Record<string, Band> = { child: 'children', adult: 'adults', elder: 'elders' };

export function weightsForBand(ancestries: Ancestries, age: string): Record<string, number> {
  const band = BAND_OF[age];
  const weights = Object.fromEntries(Object.entries(ancestries).map(([key, c]) => [key, c[band]]));
  return sum(Object.values(weights)) ? weights : { [NEUTRAL]: 1 };
}

/** Moves adults and children from one town to another, race by race. */
export function transfer(
  from: Ancestries,
  to: Ancestries,
  adults: number,
  children: number
): { source: Record<string, Cohorts>; destination: Record<string, Cohorts>; moved: Record<string, Cohorts> } {
  const share = (total: number, band: Band): Record<string, number> =>
    apportion(total, Object.fromEntries(Object.entries(from).map(([key, c]) => [key, c[band]])));
  const leavingAdults = share(adults, 'adults');
  const leavingChildren = share(children, 'children');
  const source = { ...from };
  const destination = { ...to };
  const moved: Record<string, Cohorts> = {};
  for (const [key, cohorts] of Object.entries(from)) {
    const a = leavingAdults[key];
    const c = leavingChildren[key];
    if (!a && !c) continue;
    const resident = destination[key] ?? { children: 0, adults: 0, elders: 0 };
    source[key] = { ...cohorts, adults: cohorts.adults - a, children: cohorts.children - c };
    moved[key] = { children: c, adults: a, elders: 0 };
    destination[key] = { ...resident, adults: resident.adults + a, children: resident.children + c };
  }
  return { source, destination, moved };
}

export function ancestryCounts(
  settlements: readonly { readonly settlementId: string; readonly ancestries: Ancestries }[]
): Record<string, Record<string, number>> {
  return Object.fromEntries(
    settlements.map((s) => [s.settlementId, Object.fromEntries(Object.entries(s.ancestries).map(([key, c]) => [key, totalOf(c)]))])
  );
}
