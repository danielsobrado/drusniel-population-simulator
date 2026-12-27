/** Who hears of something from somebody who was there: their household, and for weighty things their friends. */
import { groupBy, indexBy } from '../numeric/collections';
import { preferences, rankOpportunities } from '../peoples/decisions';
import type { Cast, HistoryEvent, Knowledge, Person } from '../simulation/types';
import type { Settings } from '../world/types';
import { otherEnd, Ties } from './relationships';

const knows = (p: Person, eventId: string): boolean => p.knowledge.some((k) => k.eventId === eventId);

/** Whether somebody would pass on what is not everybody's business. */
function shares(teller: Person, trust: number, profiles: Settings): boolean {
  const [choice] = rankOpportunities([
    { id: 'share', income: 0.3, risk: 0.1, relationship: trust },
    { id: 'keep', income: 0, risk: 0, motives: { discretion: 0.85 } }
  ], preferences(teller.identity, teller.upbringing, null, profiles), {
    greed: teller.personality.greed,
    caution: teller.personality.caution,
    trust: teller.personality.honesty
  });
  return choice.id === 'share';
}

export function spread(cast: Cast, events: readonly HistoryEvent[], day: number, config: Settings, profiles: Settings): Cast {
  const worth = events.filter((e) => e.importance >= config.minImportance && e.visibility !== 'private' && e.source !== 'generated-prehistory' && e.participants.length > 0);
  if (worth.length === 0) return cast;
  const people = indexBy(cast.people, (p) => p.id);
  const homes = groupBy(cast.people, (p) => p.householdId);
  const ties = new Ties(cast.relationships, cast.relSeq);
  const learned = new Map<string, Knowledge[]>();
  for (const e of worth) {
    const witnesses = new Set(e.participants.map((x) => x.personId));
    const tell = (listener: Person, fromId: string, confidence: number): void => {
      if (!listener.alive || witnesses.has(listener.id) || knows(listener, e.id)) return;
      const fresh = learned.get(listener.id) ?? [];
      if (fresh.some((k) => k.eventId === e.id)) return;
      learned.set(listener.id, [...fresh, { eventId: e.id, learnedDay: day, how: 'told', fromId, confidence }]);
    };
    for (const { personId } of e.participants) {
      const teller = people.get(personId);
      if (!teller) continue;
      for (const other of homes.get(teller.householdId) ?? []) tell(other, teller.id, config.told);
      if (e.importance < 4) continue;
      for (const tie of ties.of(teller.id, 'friend')) {
        const listener = people.get(otherEnd(tie, teller.id));
        if (!listener || listener.settlementId !== teller.settlementId || listener.journeyId !== teller.journeyId) continue;
        if (e.visibility === 'public' || shares(teller, tie.trust, profiles)) tell(listener, teller.id, config.friend);
      }
    }
  }
  if (learned.size === 0) return cast;
  return {
    ...cast,
    people: cast.people.map((p) => {
      const fresh = learned.get(p.id);
      return fresh ? { ...p, knowledge: [...p.knowledge, ...fresh].slice(-config.maxEntries) } : p;
    })
  };
}
