/** Ages, births and hunger by race. What a race leaves open follows the scenario's neutral rules. */
import { sumOf } from '../numeric/python';
import type { Settings } from '../world/types';
import { totalOf, type Cohorts } from '../simulation/types';

export function personRules(neutral: Settings, ancestry: string): Settings {
  const own: Settings = neutral.ancestries?.[ancestry] ?? {};
  if (!own.ages) {
    const known = ['retireFrom', 'fertilityAges'].filter((key) => key in own).map((key) => [key, own[key]]);
    return { ...neutral, ...Object.fromEntries(known) };
  }
  const { ages } = own;
  return {
    ...neutral,
    ages,
    traderAges: ages.adult,
    retireFrom: own.retireFrom ?? ages.elder[0],
    fertilityAges: own.fertilityAges ?? ages.adult
  };
}

export function demographicRules(neutral: Settings, own: Settings): Settings {
  const changes: Settings = {};
  for (const key of ['birthsPerAdultPerYear', 'deathRatePerYear']) if (key in own) changes[key] = own[key];
  const { ages } = own;
  if (ages) changes.bandYears = { children: ages.adult[0], adults: ages.elder[0] - ages.adult[0] };
  if ('lifespanYears' in own && !('deathRatePerYear' in changes)) {
    changes.deathRatePerYear = { ...neutral.deathRatePerYear, elders: 1 / (own.lifespanYears - ages.elder[0]) };
  }
  return { ...neutral, ...changes };
}

export function foodMultiplier(ancestries: Settings, cohorts: Readonly<Record<string, Cohorts>>): number {
  const size = sumOf(Object.values(cohorts), totalOf);
  if (!size) return 1;
  return sumOf(Object.entries(cohorts), ([key, c]) => totalOf(c) * (ancestries[key]?.foodMultiplier ?? 1)) / size;
}
