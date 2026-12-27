import { compareKeys, sortBy, unique } from '../numeric/collections';
import { sumOf } from '../numeric/python';
import type { Settings } from '../world/types';
import type { Business, Cohorts, Employment, SectorEmployment } from './types';

export function labourSupply(cohorts: Cohorts, participation: Settings): number {
  return Math.floor(cohorts.adults * participation.adults + cohorts.elders * participation.elders);
}

/** Sectors take workers in order of priority, and businesses in order of id. */
export function fillJobs(
  businesses: readonly Business[],
  supply: number,
  priority: readonly string[],
  daysPerMonth: number
): { businesses: Business[]; employment: Employment; sectors: SectorEmployment[] } {
  const rank = (sector: string): number => (priority.includes(sector) ? priority.indexOf(sector) : priority.length);
  const ranks = businesses.map((b) => rank(b.sector));
  const order = [...businesses.keys()].sort((i, j) => ranks[i] - ranks[j] || compareKeys(businesses[i].id, businesses[j].id));
  const filled = new Array<number>(businesses.length).fill(0);
  let left = supply;
  for (const i of order) {
    filled[i] = Math.min(left, businesses[i].staff);
    left -= filled[i];
  }
  const updated = businesses.map((b, i) => (b.filled === filled[i] ? b : { ...b, filled: filled[i] }));
  const employed = supply - left;
  const sectors = sortBy(unique(updated.map((b) => b.sector)), rank).map((sector): SectorEmployment => {
    const members = updated.filter((b) => b.sector === sector);
    return { sector, businesses: members.length, demand: sumOf(members, (b) => b.staff), filled: sumOf(members, (b) => b.filled) };
  });
  return {
    businesses: updated,
    employment: {
      labourSupply: supply,
      employed,
      unemployed: supply - employed,
      vacancies: sumOf(businesses, (b) => b.staff) - employed,
      wageBillPerMonth: sumOf(updated, (b) => b.filled * b.wage) * daysPerMonth
    },
    sectors
  };
}
