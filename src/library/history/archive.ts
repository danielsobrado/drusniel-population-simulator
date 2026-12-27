/** Everything that happened in a scenario, in memory, found by person, place or thing, cause, kind and day. */
import { sortBy, unique } from '../numeric/collections';
import type { HistoryEvent } from '../simulation/types';
import { eventNumber } from './recorder';

export interface HistoryQuery {
  readonly person?: string;
  /** A town, road, business, caravan, household or anything else that events name. */
  readonly entity?: string;
  readonly kinds?: readonly string[];
  readonly categories?: readonly string[];
  readonly sources?: readonly HistoryEvent['source'][];
  readonly minImportance?: number;
  readonly fromDay?: number;
  readonly toDay?: number;
  readonly newestFirst?: boolean;
  readonly limit?: number;
}

const entitiesOf = (e: HistoryEvent): string[] =>
  unique([e.settlementId, e.routeId, e.businessId, e.caravanId, e.householdId, e.locationId, ...e.relatedEntities].filter((x): x is string => Boolean(x)));

class Index {
  private readonly at = new Map<string, HistoryEvent[]>();

  public add(key: string, event: HistoryEvent): void {
    const own = this.at.get(key);
    if (own) own.push(event);
    else this.at.set(key, [event]);
  }

  public get(key: string): readonly HistoryEvent[] {
    return this.at.get(key) ?? [];
  }
}

export class HistoryArchive {
  private readonly events: HistoryEvent[] = [];
  private readonly byId = new Map<string, HistoryEvent>();
  private readonly people = new Index();
  private readonly entities = new Index();
  private readonly causes = new Index();
  private readonly kinds = new Index();

  public constructor(events: readonly HistoryEvent[] = []) {
    this.append(events);
  }

  public get all(): readonly HistoryEvent[] {
    return this.events;
  }

  public append(events: readonly HistoryEvent[]): void {
    for (const e of events) {
      this.events.push(e);
      this.byId.set(e.id, e);
      this.kinds.add(e.kind, e);
      for (const id of unique(e.participants.map((p) => p.personId))) this.people.add(id, e);
      for (const id of entitiesOf(e)) this.entities.add(id, e);
      for (const id of e.causedBy) this.causes.add(id, e);
    }
  }

  public get(id: string): HistoryEvent | null {
    return this.byId.get(id) ?? null;
  }

  public many(ids: Iterable<string>): HistoryEvent[] {
    return sortBy([...ids].flatMap((id) => this.byId.get(id) ?? []), (e) => e.seq);
  }

  /** Later events that name this one as a cause. */
  public consequences(id: string): readonly HistoryEvent[] {
    return this.causes.get(id);
  }

  /** What led to an event, back to the beginning, nearest first. */
  public causesOf(id: string): HistoryEvent[] {
    const found = new Map<string, HistoryEvent>();
    const queue = [...(this.get(id)?.causedBy ?? [])];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const e = this.get(next);
      if (!e || found.has(next)) continue;
      found.set(next, e);
      queue.push(...sortBy(e.causedBy, (x) => -eventNumber(x)));
    }
    return [...found.values()];
  }

  /** Events that fit, by day. */
  public query(q: HistoryQuery = {}): HistoryEvent[] {
    const start = q.person ? this.people.get(q.person) : q.entity ? this.entities.get(q.entity) : q.kinds?.length === 1 ? this.kinds.get(q.kinds[0]) : this.events;
    const found = start.filter((e) =>
      e.importance >= (q.minImportance ?? 1)
      && (!q.person || !q.entity || entitiesOf(e).includes(q.entity))
      && (!q.kinds?.length || q.kinds.includes(e.kind))
      && (!q.categories?.length || q.categories.includes(e.category))
      && (!q.sources?.length || q.sources.includes(e.source))
      && (q.fromDay === undefined || e.day >= q.fromDay)
      && (q.toDay === undefined || e.day <= q.toDay));
    found.sort((a, b) => a.day - b.day || a.seq - b.seq);
    if (q.newestFirst) found.reverse();
    return q.limit === undefined ? found : found.slice(0, q.limit);
  }
}
