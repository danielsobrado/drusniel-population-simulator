/** Weighs opportunities against each other, and says what each score is made of. */
import { sortBy } from '../numeric/collections';
import { round, sum } from '../numeric/python';
import type { Settings } from '../world/types';
import { profileKey } from './catalog';
import type { CivicIdentity, Upbringing } from './types';

export interface Opportunity {
  readonly id: string;
  readonly income: number;
  readonly risk: number;
  readonly motives?: Readonly<Record<string, number>>;
  readonly relationship?: number;
}

export interface Ranked {
  readonly id: string;
  readonly score: number;
  readonly contributions: Readonly<Record<'income' | 'risk' | 'relationships' | 'culture', number>>;
}

/** What somebody cares for: a quarter who they are, half how they grew up, a fifth where they live. */
export function preferences(
  identity: CivicIdentity,
  upbringing: Upbringing,
  local: CivicIdentity | null,
  profiles: Settings
): Record<string, number> {
  const layers: [string | null, number][] = [[profileKey(identity), 0.25], [profileKey(upbringing), 0.55], [profileKey(local), 0.2]];
  const result: Record<string, number> = {};
  for (const [key, weight] of layers) {
    const own: Record<string, number> = (key && profiles[key]?.preferences) || {};
    for (const [name, value] of Object.entries(own)) result[name] = (result[name] ?? 0) + weight * value;
  }
  return result;
}

export function rankOpportunities(
  options: readonly Opportunity[],
  weights: Readonly<Record<string, number>>,
  { greed = 0.5, caution = 0.5, trust = 0.5, urgency = 0, variation = 1 } = {}
): Ranked[] {
  const rows = options.map((option): Ranked => {
    const income = option.income * (0.75 + greed + 2 * urgency);
    const risk = -option.risk * (0.5 + caution);
    const relationships = (option.relationship ?? 0) * trust;
    const culture = sum(Object.entries(option.motives ?? {}).map(([m, value]) => (weights[m] ?? 0) * value)) * variation;
    return {
      id: option.id,
      score: round(sum([income, risk, relationships, culture]), 5),
      contributions: { income: round(income, 5), risk: round(risk, 5), relationships: round(relationships, 5), culture: round(culture, 5) }
    };
  });
  return sortBy(rows, (row) => [-row.score, row.id]);
}
