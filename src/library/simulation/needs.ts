import { fixed, round, sumOf } from '../numeric/python';
import type { Settings } from '../world/types';
import type { Business, Employment, FoodBalance, Need } from './types';

export function needStatus(value: number, thresholds: Settings): Need['status'] {
  return value < thresholds.critical ? 'critical' : value < thresholds.strained ? 'strained' : 'ok';
}

/** Housing, livelihood and safety, each with the reason behind it. */
export function assessNeeds(
  { population, households, overcrowded, businesses, employment }: { population: number; households: number; overcrowded: number; businesses: readonly Business[]; employment: Employment },
  config: Settings
): Need[] {
  const need = (id: string, label: string, value: number, explanation: string): Need =>
    ({ id, label, value: round(value, 4), status: needStatus(value, config.thresholds), explanation });
  const guards = sumOf(businesses.filter((b) => b.sector === 'security'), (b) => b.filled);
  const wanted = (population / 1000) * config.securityPerThousand;
  const { employed, labourSupply, unemployed, vacancies } = employment;
  return [
    need('housing', 'Housing', households ? (households - overcrowded) / households : 1, overcrowded
      ? `${fixed(overcrowded)} of ${fixed(households)} households have no free dwelling and share overcrowded homes.`
      : `All ${fixed(households)} households are housed.`),
    need('livelihood', 'Livelihood', labourSupply ? employed / labourSupply : 1,
      `${fixed(employed)} of ${fixed(labourSupply)} workers employed; ${fixed(unemployed)} without work, ${fixed(vacancies)} posts unfilled.`),
    need('safety', 'Safety', wanted ? Math.min(2, guards / wanted) : 1,
      `${fixed(guards)} guards and soldiers against ${fixed(wanted)} wanted (${config.securityPerThousand} per 1,000).`)
  ];
}

export function foodNeed(food: FoodBalance, granary: number, daysPerMonth: number, thresholds: Settings): Need {
  const daily = food.wanted ? food.wanted / daysPerMonth : 0;
  return {
    id: 'food',
    label: 'Food',
    value: food.security,
    status: needStatus(food.security, thresholds),
    explanation:
      `Ate ${fixed(food.eaten)} of ${fixed(food.wanted)} rations: ${fixed(food.local)} grown in town, ${fixed(food.hinterland)} sent by ` +
      `${fixed(food.ruralPopulation)} rural neighbours, the rest from the granary and market. Granary holds ${daily ? fixed(granary / daily) : '—'} days.`
  };
}
