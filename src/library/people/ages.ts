import type { Random } from '../numeric/random';
import type { Person } from '../simulation/types';
import type { Settings } from '../world/types';

export type Age = 'child' | 'adult' | 'elder';
export const COHORT_OF = { child: 'children', adult: 'adults', elder: 'elders' } as const;

export function birthDay(random: Random, age: Age, config: Settings): number {
  const [low, high] = config.ages[age];
  const year: number = config.daysPerYear;
  return -(random.int(low, high) * year + random.int(0, year - 1));
}

export const ageOf = (person: Pick<Person, 'birthDay'>, day: number, config: Settings): number =>
  Math.floor((day - person.birthDay) / config.daysPerYear);

export function bandOf(age: number, config: Settings): Age {
  return age < config.ages.adult[0] ? 'child' : age < config.ages.elder[0] ? 'adult' : 'elder';
}
