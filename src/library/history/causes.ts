/**
 * What led to what, where the simulation itself decided it: the business closed, so its workers lost their work. An
 * influence on chances, such as hunger on deaths, is a fact of the time and never a cause.
 */
import { indexBy, sortBy, unique } from '../numeric/collections';
import type { Cast, HistoryEvent, LifeEvent } from '../simulation/types';
import { eventNumber } from './recorder';

/** Earlier events of the same person that led to one of this kind. */
const PERSONAL: Record<string, readonly string[]> = { outlaw: ['lost-work'], caught: ['outlaw'], moved: ['lost-work'], dismissed: ['smuggling'] };

/** Gives the latest events of everyone who took part the ids of what was recorded. */
export function stampLatest(cast: Cast, events: readonly HistoryEvent[], keep: number): Cast {
  const touched = new Map<string, HistoryEvent[]>();
  for (const e of events) {
    if (e.source === 'generated-prehistory') continue;
    for (const { personId } of e.participants) {
      const own = touched.get(personId);
      if (own) own.push(e);
      else touched.set(personId, [e]);
    }
  }
  if (touched.size === 0) return cast;
  return {
    ...cast,
    people: cast.people.map((p) => {
      const own = touched.get(p.id);
      if (!own) return p;
      const latest: LifeEvent[] = [...p.events];
      for (const e of own) {
        const slot = latest.findIndex((x) => x.kind === e.kind && x.day === e.day && x.eventId === null);
        if (slot < 0) latest.push({ day: e.day, kind: e.kind, text: e.summary, eventId: e.id });
        else latest[slot] = { ...latest[slot], eventId: e.id };
      }
      return { ...p, events: latest.slice(-keep) };
    })
  };
}

export function linkCauses(events: readonly HistoryEvent[], cast: Cast): HistoryEvent[] {
  if (!events.some((e) => e.kind in PERSONAL || e.kind === 'lost-work' || e.kind === 'trader')) return [...events];
  const people = indexBy(cast.people, (p) => p.id);
  const closed = new Map(events.filter((e) => e.kind === 'closed' && e.businessId).map((e) => [e.businessId, e.id]));
  const dismissed = events.filter((e) => e.kind === 'dismissed');
  return events.map((e) => {
    const causes: string[] = [];
    const closure = closed.get(e.businessId);
    if (e.kind === 'lost-work' && closure) causes.push(closure);
    if (e.kind in PERSONAL && e.participants.length > 0) {
      const earlier = (people.get(e.participants[0].personId)?.events ?? []).filter((x) => PERSONAL[e.kind].includes(x.kind) && x.eventId && eventNumber(x.eventId) < e.seq);
      if (earlier.length > 0) causes.push(earlier[earlier.length - 1].eventId as string);
    }
    if (e.kind === 'trader') causes.push(...dismissed.filter((d) => d.routeId === e.routeId).map((d) => d.id));
    return causes.length > 0 ? { ...e, causedBy: sortBy(unique([...e.causedBy, ...causes]), eventNumber) } : e;
  });
}
