/** How a town lives and works: built once from the map, and worked out again from its people every month. */
import { sumOf } from '../numeric/python';
import type { Settings, TownRecord } from '../world/types';
import { generateBusinesses } from './businesses';
import { fillJobs, labourSupply } from './employment';
import { deriveHouseholds } from './households';
import { buildHousing, occupy } from './housing';
import { assessNeeds } from './needs';
import { totalOf, type Cohorts, type Society } from './types';

export function assembleSociety(
  { housing, businesses }: Pick<Society, 'housing' | 'businesses'>,
  cohorts: Cohorts,
  config: Settings,
  daysPerMonth: number
): Society {
  const groups = deriveHouseholds(cohorts, config.households);
  const households = sumOf(groups, (g) => g.households);
  const homes = occupy(housing, households);
  const jobs = fillJobs(businesses, labourSupply(cohorts, config.labour.participation), config.labour.priority, daysPerMonth);
  return {
    households: groups,
    housing: homes.housing,
    overcrowdedHouseholds: homes.overcrowded,
    businesses: jobs.businesses,
    employment: jobs.employment,
    sectors: jobs.sectors,
    needs: assessNeeds(
      { population: totalOf(cohorts), households, overcrowded: homes.overcrowded, businesses: jobs.businesses, employment: jobs.employment },
      config.needs
    )
  };
}

export function initialSociety(town: TownRecord, cohorts: Cohorts, config: Settings, daysPerMonth: number): Society {
  const households = sumOf(deriveHouseholds(cohorts, config.households), (g) => g.households);
  const housing = buildHousing(households, town.class, config.housing);
  const businesses = generateBusinesses(town, labourSupply(cohorts, config.labour.participation), config);
  return assembleSociety({ housing, businesses }, cohorts, config, daysPerMonth);
}

/** What does not add up; nothing, unless there is a fault. */
export function checkSociety(population: number, cohorts: Cohorts, society: Society): string[] {
  const broken: string[] = [];
  const { households, housing, businesses, employment } = society;
  const members = { children: sumOf(households, (g) => g.children), adults: sumOf(households, (g) => g.adults), elders: sumOf(households, (g) => g.elders) };
  const same = members.children === cohorts.children && members.adults === cohorts.adults && members.elders === cohorts.elders;
  if (!same || totalOf(cohorts) !== population) broken.push('households do not account for the population');
  if (households.some((g) => g.children && !g.adults && g.kind !== 'communal')) broken.push('children in a household without an adult');
  if (sumOf(housing, (h) => h.occupied) + society.overcrowdedHouseholds !== sumOf(households, (g) => g.households)) broken.push('housing occupancy does not match households');
  if (housing.some((h) => h.occupied > h.capacity)) broken.push('a housing type is over capacity');
  if (businesses.some((b) => b.filled > b.staff || b.filled < 0)) broken.push('a business is staffed beyond its posts');
  if (employment.employed > employment.labourSupply) broken.push('more jobs filled than eligible workers');
  if (sumOf(businesses, (b) => b.filled) !== employment.employed) broken.push('employment total does not match businesses');
  return broken;
}
