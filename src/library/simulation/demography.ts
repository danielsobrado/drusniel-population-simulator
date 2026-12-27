/**
 * Births, deaths and growing up, month by month. What is expected in fractions becomes whole people by a seeded
 * draw, one stream for each month and town, so that 100 days in one step equal 100 steps of a day.
 */
import { ConsistencyError } from '../errors';
import { mapValues, sorted } from '../numeric/collections';
import { sum } from '../numeric/python';
import { Random } from '../numeric/random';
import { demographicRules } from '../peoples/physiology';
import { combined } from '../peoples/population';
import type { Settings } from '../world/types';
import { BANDS, NO_VITALS, totalOf, type Cohorts, type SettlementState, type Vitals } from './types';

function draw(random: Random, expected: number, cap: number): number {
  const whole = Math.floor(expected);
  return Math.min(cap, whole + (random.random() < expected - whole ? 1 : 0));
}

interface Month {
  readonly cohorts: Cohorts;
  readonly births: number;
  readonly deaths: Cohorts;
}

function monthOf(c: Cohorts, random: Random, params: Settings, monthsPerYear: number, mortality: number): Month {
  const rate = (band: string): number => params.deathRatePerYear[band] * mortality;
  const years = params.bandYears;
  const births = draw(random, (c.adults * params.birthsPerAdultPerYear) / monthsPerYear, 1e9);
  const deaths: Cohorts = {
    children: draw(random, (c.children * rate('children')) / monthsPerYear, c.children),
    adults: draw(random, (c.adults * rate('adults')) / monthsPerYear, c.adults),
    elders: draw(random, (c.elders * rate('elders')) / monthsPerYear, c.elders)
  };
  const children = c.children - deaths.children;
  const adults = c.adults - deaths.adults;
  const grown = draw(random, children / (years.children * monthsPerYear), children);
  const aged = draw(random, adults / (years.adults * monthsPerYear), adults);
  return {
    cohorts: { children: children - grown + births, adults: adults + grown - aged, elders: c.elders - deaths.elders + aged },
    births,
    deaths
  };
}

export function runDemography(
  town: SettlementState,
  options: { seed: number; monthIndex: number; params: Settings; monthsPerYear: number; mortality: number; ancestries: Settings }
): SettlementState {
  const { seed, monthIndex, params, monthsPerYear, mortality, ancestries } = options;
  const months: Record<string, Month> = {};
  for (const key of sorted(Object.keys(town.ancestries))) {
    const own: Settings = ancestries[key] ?? {};
    const marker = key === 'unspecified' ? '' : `:${key}`;
    const habitat = own.environmentMortality?.[town.environment ?? ''] ?? 1;
    const random = new Random(`${seed}:${monthIndex}:${town.settlementId}${marker}`);
    months[key] = monthOf(town.ancestries[key], random, demographicRules(params, own), monthsPerYear, mortality * habitat);
  }
  const counts = mapValues(months, (m) => m.cohorts);
  const cohorts = combined(counts);
  const deaths = combined(mapValues(months, (m) => m.deaths));
  const vitals: Vitals = {
    ...NO_VITALS,
    births: sum(Object.values(months).map((m) => m.births)),
    deaths: Object.fromEntries(BANDS.map((band) => [band, deaths[band]])),
    birthsByAncestry: mapValues(months, (m) => m.births),
    deathsByAncestry: mapValues(months, (m) => m.deaths)
  };
  if (totalOf(cohorts) !== town.population + vitals.births - totalOf(deaths)) {
    throw new ConsistencyError(`demography broke population accounting for ${town.settlementId}`);
  }
  return {
    ...town,
    cohorts,
    ancestries: counts,
    population: totalOf(cohorts),
    births: town.births + vitals.births,
    deaths: town.deaths + totalOf(deaths),
    vitals
  };
}
