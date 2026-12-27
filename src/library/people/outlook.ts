/** Somebody's character beyond their three traits, and how what they live through changes it. */
import { clamp, round } from '../numeric/python';
import type { Random } from '../numeric/random';
import type { Cast, HistoryEvent, Personality, Profile, Trade } from '../simulation/types';
import type { Settings } from '../world/types';

const VALUES = ['duty', 'family', 'wealth', 'faith', 'knowledge'] as const;
const TRAITS = ['greed', 'caution', 'honesty'] as const;

export function profileFor({ greed, caution, honesty }: Personality, random: Random): Profile {
  const temperament = caution > 0.6 ? 'reserved' : greed > 0.6 ? 'assertive' : 'sociable';
  const weights: Record<string, number> = { duty: 0.3 + honesty, family: 0.3 + caution, wealth: 0.3 + greed, faith: 0.5, knowledge: 0.5 };
  const first = random.weighted(VALUES, VALUES.map((v) => weights[v]));
  const rest = VALUES.filter((v) => v !== first);
  return { temperament, values: [first, random.weighted(rest, rest.map((v) => weights[v]))] };
}

export function applyExperience(cast: Cast, events: readonly HistoryEvent[], config: Settings): Cast {
  const changes = new Map<string, Partial<Record<(typeof TRAITS)[number], number>>>();
  for (const e of events) {
    const byRole = config[e.kind];
    if (!byRole) continue;
    for (const { personId, role } of e.participants) {
      const change = byRole[role] ?? byRole.any;
      if (!change) continue;
      const own = changes.get(personId) ?? {};
      for (const trait of TRAITS) if (trait in change) own[trait] = (own[trait] ?? 0) + change[trait];
      changes.set(personId, own);
    }
  }
  if (changes.size === 0) return cast;
  return {
    ...cast,
    people: cast.people.map((p) => {
      const change = changes.get(p.id);
      if (!change) return p;
      const personality = { ...p.personality };
      for (const trait of TRAITS) if (trait in change) personality[trait] = round(clamp(personality[trait] + (change[trait] ?? 0), 0, 1), 2);
      return { ...p, personality };
    })
  };
}

/** The trade record of a caravan master follows the person's character. */
export function inCharacter(trade: Trade, cast: Cast): Trade {
  const traits = new Map(cast.people.filter((p) => p.alive && p.traderId).map((p) => [p.traderId as string, p.personality]));
  const same = (a: Personality, b: Personality): boolean => TRAITS.every((t) => a[t] === b[t]);
  if (trade.traders.every((t) => same(traits.get(t.id) ?? t.personality, t.personality))) return trade;
  return { ...trade, traders: trade.traders.map((t) => ({ ...t, personality: traits.get(t.id) ?? t.personality })) };
}
