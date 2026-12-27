/** What households of three standings earn, spend, save and owe, in copper. */
import { sortBy } from '../numeric/collections';
import { round, sum, sumOf } from '../numeric/python';
import type { Settings } from '../world/types';
import type { FinanceTier, HouseholdFinances } from './types';

export const NO_FINANCES: HouseholdFinances = { tiers: [], foodAccess: 1, strugglingHouseholds: 0, hardshipMonths: 0 };

function sizes(total: number, config: Settings): Record<string, number> {
  const shares = Object.entries<Settings>(config.tiers).map(([key, tier]) => ({ key, exact: total * tier.share }));
  const counts: Record<string, number> = {};
  for (const { key, exact } of shares) counts[key] = Math.floor(exact);
  const left = total - sum(Object.values(counts));
  for (const { key } of sortBy(shares, (s) => [-(s.exact - counts[s.key]), s.key]).slice(0, left)) counts[key] += 1;
  return counts;
}

export function initialFinances(households: number, config: Settings): HouseholdFinances {
  if (!config.enabled) return NO_FINANCES;
  const counts = sizes(households, config);
  return {
    ...NO_FINANCES,
    tiers: Object.entries<Settings>(config.tiers).map(([name, tier]) => ({
      name,
      households: counts[name],
      savings: round(counts[name] * tier.initialSavings, 2),
      arrears: 0,
      income: 0,
      spent: 0,
      foodAccess: 1
    }))
  };
}

export function financesMonth(
  previous: HouseholdFinances,
  month: { households: number; population: number; income: number; rationPrice: number; rationMultiplier: number; rationsPerPersonDay: number; days: number },
  config: Settings
): HouseholdFinances {
  const { households } = month;
  if (!config.enabled || !households) return previous;
  const counts = sizes(households, config);
  const names = Object.keys(config.tiers);
  const weights = Object.fromEntries(names.map((name) => [name, counts[name] * config.tiers[name].wageWeight]));
  const allWeight = sum(Object.values(weights));
  const foodCost = month.population * month.rationMultiplier * month.rationsPerPersonDay * month.days * month.rationPrice * config.copperPerTradeValue;
  let paid = 0;
  let due = 0;
  let struggling = 0;
  const tiers = names.map((name): FinanceTier => {
    const count = counts[name];
    const before = previous.tiers.find((t) => t.name === name);
    const earned = allWeight ? (month.income * weights[name]) / allWeight : 0;
    const owedFood = (foodCost * count) / households;
    const owedHome = count * config.housingCostPerHousehold;
    const cash = (before?.savings ?? 0) + earned;
    const food = Math.min(cash, owedFood);
    const home = Math.min(cash - food, owedHome);
    let arrears = Math.min(count * config.maxArrearsPerHousehold, (before?.arrears ?? 0) + owedHome - home);
    const extra = cash - food - home;
    const payment = Math.min(arrears, extra * config.debtRepaymentShare);
    arrears -= payment;
    const access = owedFood ? food / owedFood : 1;
    paid += food;
    due += owedFood;
    struggling += round(count * (1 - access));
    return {
      name,
      households: count,
      savings: round(Math.max(0, extra - payment), 2),
      arrears: round(arrears, 2),
      income: round(earned, 2),
      spent: round(food + home, 2),
      foodAccess: round(access, 4)
    };
  });
  const access = due ? Math.min(1, paid / due) : 1;
  return {
    tiers,
    foodAccess: round(access, 4),
    strugglingHouseholds: struggling,
    hardshipMonths: access < 0.95 ? previous.hardshipMonths + 1 : 0
  };
}

export const savingsOf = (finances: HouseholdFinances): number => sumOf(finances.tiers, (t) => t.savings);
