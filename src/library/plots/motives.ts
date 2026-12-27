/** Why somebody would plot, read from what has happened to them and how their town fares. */
import { CAMP } from '../economy/bandits';
import { minBy, sortBy } from '../numeric/collections';
import type { Ties } from '../people/relationships';
import { otherEnd } from '../people/relationships';
import type { Person, SettlementState, Trade } from '../simulation/types';
import type { Plot } from './types';

export interface Scene {
  readonly town: SettlementState;
  readonly people: ReadonlyMap<string, Person>;
  readonly ties: Ties;
  readonly trade: Trade;
  readonly day: number;
  readonly year: number;
}

export interface Motive {
  readonly target: Plot['target'];
  /** How strong it is, 0 to 1. */
  readonly strength: number;
}

const full = (p: Person): string => `${p.name} ${p.family}`;
const theTown = ({ town }: Scene): Plot['target'] => ({ kind: 'settlement', id: town.settlementId, name: town.name });

/** Each reason: whether this person has it, and against whom. */
export const REASONS: Readonly<Record<string, (p: Person, scene: Scene) => Motive | null>> = {
  /** Lost their post at a business that still stands. */
  'let-go': (p, { town, ties, day, year }) => {
    if (p.role !== 'unemployed') return null;
    const jobs = ties.of(p.id, 'employer', { ended: true }).filter((t) => t.b === p.id && t.until !== null && day - t.until < year);
    const last = minBy(jobs, (t) => -(t.until as number));
    const business = last && town.society.businesses.find((b) => b.id === last.a);
    return business ? { target: { kind: 'business', id: business.id, name: business.name }, strength: Math.min(1, 0.4 + p.idleMonths / 12) } : null;
  },
  /** A rival has money in a business of the town. */
  'rival-owner': (p, { town, ties, people, trade }) => {
    for (const tie of ties.of(p.id, 'rival')) {
      const rival = people.get(otherEnd(tie, p.id));
      const owns = rival?.traderId ? trade.traders.find((t) => t.id === rival.traderId)?.owns ?? [] : [];
      const business = town.society.businesses.find((b) => owns.includes(b.id));
      if (business) return { target: { kind: 'business', id: business.id, name: business.name }, strength: Math.min(1, 0.5 - tie.trust / 2) };
    }
    return null;
  },
  /** Bad blood between two people of the same town. */
  feud: (p, { ties, people }) => {
    const foes = ties.of(p.id, 'rival').flatMap((tie) => {
      const rival = people.get(otherEnd(tie, p.id));
      return rival?.alive && !rival.journeyId && rival.settlementId === p.settlementId && rival.role !== 'imprisoned' && rival.role !== 'outlaw' ? [{ rival, trust: tie.trust }] : [];
    });
    const [worst] = sortBy(foes, (f) => [f.trust, f.rival.id]);
    return worst ? { target: { kind: 'person', id: worst.rival.id, name: full(worst.rival) }, strength: Math.min(1, 0.35 - worst.trust / 2) } : null;
  },
  greed: (p, scene) => (p.personality.greed > 0.65 && scene.town.economy.treasury > 100 ? { target: theTown(scene), strength: p.personality.greed } : null),
  'out-of-work': (p, scene) => {
    const road = scene.trade.routes.some((r) => r.settlementId === scene.town.settlementId && (r.bandits > 0 || r.lair === CAMP));
    return p.role === 'unemployed' && p.idleMonths >= 4 && road ? { target: theTown(scene), strength: Math.min(1, p.idleMonths / 14) } : null;
  },
  hunger: (_, scene) => {
    const { food, finances } = scene.town.economy;
    const want = Math.max(1 - food.security, finances.tiers.length > 0 ? 1 - finances.foodAccess : 0);
    return want > 0.05 ? { target: theTown(scene), strength: Math.min(1, 0.4 + want * 2) } : null;
  }
};

/** Greed, daring and dishonesty weighed together, 0 to 1. */
export const readiness = ({ personality: { greed, caution, honesty } }: Person): number => 0.3 * greed + 0.25 * (1 - caution) + 0.45 * (1 - honesty);

export const canPlot = (p: Person): boolean => p.alive && !p.journeyId && !['child', 'outlaw', 'imprisoned'].includes(p.role);
