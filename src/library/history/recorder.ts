/** Turns what happened into numbered events. The kind says how much it matters and who hears of it, unless told otherwise. */
import type { Cast, HistoryEvent, Incident } from '../simulation/types';
import type { Settings } from '../world/types';

/** The first meeting of somebody with the player. */
export const MET = 'met-player';
/** Somebody learned that the player slew a person. */
export const BLAMED = 'blamed';
/** Somebody took to the road to avenge a relative. */
export const AVENGER = 'avenger';

export interface RecordOptions {
  readonly source?: HistoryEvent['source'];
  readonly precision?: HistoryEvent['datePrecision'];
}

export function record(i: Incident, seq: number, day: number, config: Settings, { source = 'simulation', precision = 'month' }: RecordOptions = {}): HistoryEvent {
  const [category, importance, visibility] = config.kinds[i.kind] ?? config.default;
  const participants = i.participants?.length ? i.participants : i.person ? [{ personId: i.person, role: i.role ?? 'subject' }] : [];
  return {
    schemaVersion: 1,
    id: `event:${seq}`,
    seq,
    day: i.day ?? day,
    datePrecision: i.precision ?? precision,
    kind: i.kind,
    category: i.category ?? category,
    source: i.source ?? source,
    settlementId: i.settlementId ?? null,
    locationId: i.locationId ?? null,
    routeId: i.routeId ?? null,
    businessId: i.businessId ?? null,
    caravanId: i.caravanId ?? null,
    householdId: i.householdId ?? null,
    participants,
    relatedEntities: i.relatedEntities ?? [],
    facts: i.facts ?? {},
    causedBy: i.causedBy ?? [],
    effects: i.effects ?? [],
    importance: i.importance ?? importance,
    visibility: i.visibility ?? visibility,
    summary: i.message
  };
}

export const eventNumber = (id: string): number => Number(id.slice(id.indexOf(':') + 1));

/** Puts what mattered on the lasting timeline of everyone who took part. */
export function onTimelines(cast: Cast, events: readonly HistoryEvent[], minImportance: number): Cast {
  const adds = new Map<string, string[]>();
  for (const e of events) {
    if (e.importance < minImportance) continue;
    for (const { personId } of e.participants) adds.set(personId, [...(adds.get(personId) ?? []), e.id]);
  }
  if (adds.size === 0) return cast;
  return {
    ...cast,
    people: cast.people.map((p) => {
      const own = adds.get(p.id);
      return own ? { ...p, timeline: [...p.timeline, ...own.filter((id) => !p.timeline.includes(id))] } : p;
    })
  };
}

/** Points each new tie at the event that made it. */
export function withOrigins(cast: Cast, incidents: readonly Incident[], events: readonly HistoryEvent[]): Cast {
  const origin = new Map(incidents.flatMap((incident, i) => (incident.ties ?? []).map((tie) => [tie, events[i].id] as const)));
  if (origin.size === 0) return cast;
  return { ...cast, relationships: cast.relationships.map((r) => (origin.has(r.id) ? { ...r, origin: origin.get(r.id) as string } : r)) };
}
