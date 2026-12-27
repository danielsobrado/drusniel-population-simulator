/** News travels only with those who travel: caravans and parties take along what their town knows, and tell it on arrival. */
import { groupBy, indexBy, sortBy, unique } from '../numeric/collections';
import type { Caravan, Cast, HistoryEvent, Journey, Knowledge, Person, Trade, TravelState } from './types';
import { underWay } from './types';
import type { Settings } from '../world/types';

type Dates = Readonly<Record<string, number>>;

/** Notes who leads each caravan. */
export function assignCarriers(trade: Trade, cast: Cast): Trade {
  if (trade.caravans.every((c) => c.carrierId || !c.traderId)) return trade;
  const holders = new Map(cast.people.filter((p) => p.alive && p.traderId).map((p) => [p.traderId, p.id]));
  return { ...trade, caravans: trade.caravans.map((c) => (c.carrierId ? c : { ...c, carrierId: holders.get(c.traderId) ?? null })) };
}

/** The most recently published, even where an old report comes late. */
const newest = (items: readonly string[], published: Dates, keep: number): string[] =>
  (keep > 0 ? sortBy(unique(items.filter((x) => x in published)), (x) => published[x]).slice(-keep) : []);

const current = (items: readonly string[], published: Dates, day: number, maxAge: number): string[] =>
  items.filter((x) => x in published && day - published[x] >= 0 && day - published[x] <= maxAge);

/** What happened becomes the talk of its town. */
export function remember(state: TravelState, events: readonly HistoryEvent[], minimum: number, keep: number): TravelState {
  const heard = events.filter((e) => e.settlementId && (e.visibility === 'public' || e.visibility === 'settlement') && e.importance >= minimum && e.source !== 'generated-prehistory');
  if (heard.length === 0) return state;
  const news: Record<string, readonly string[]> = { ...state.news };
  const published: Record<string, number> = { ...state.newsPublishedDays };
  const witnesses: Record<string, readonly string[]> = { ...state.newsWitnesses };
  for (const e of heard) {
    const town = e.settlementId as string;
    published[e.id] = e.day;
    news[town] = newest([...(news[town] ?? []), e.id], published, keep);
    if (e.participants.length > 0) witnesses[e.id] = e.participants.map((p) => p.personId);
  }
  return { ...state, news, newsPublishedDays: published, newsWitnesses: witnesses };
}

/** Old news is no longer told. */
export function expire(state: TravelState, day: number, maxAge: number): TravelState {
  let changed = false;
  const news: Record<string, readonly string[]> = {};
  for (const [town, items] of Object.entries(state.news)) {
    const kept = current(items, state.newsPublishedDays, day, maxAge);
    changed ||= kept.length !== items.length || kept.length === 0;
    if (kept.length > 0) news[town] = kept;
  }
  return changed ? { ...state, news } : state;
}

export function propagate(
  start: TravelState,
  cast: Cast,
  startTrade: Trade,
  arrivals: readonly Journey[],
  convoys: readonly Caravan[],
  { day, knowledge, travel }: { day: number; knowledge: Settings; travel: Settings }
): { travel: TravelState; cast: Cast; trade: Trade } {
  const maxAge = travel.newsMaxAgeDays ?? 90;
  const state = expire(start, day, maxAge);
  const published = state.newsPublishedDays;
  const news: Record<string, readonly string[]> = { ...state.news };
  const trade = assignCarriers(startTrade, cast);
  const people = indexBy(cast.people, (p) => p.id);
  let changed = false;
  const learn = (p: Person, items: readonly string[], fromId: string | null, visited: Person['visited'] = p.visited): void => {
    const known = new Set(p.knowledge.map((k) => k.eventId));
    const fresh = items
      .filter((x) => !known.has(x) && !state.newsWitnesses[x]?.includes(p.id))
      .map((eventId): Knowledge => ({ eventId, learnedDay: day, how: 'rumour', fromId, confidence: knowledge.rumour }));
    if (fresh.length === 0 && visited === p.visited) return;
    people.set(p.id, { ...p, visited, knowledge: [...p.knowledge, ...fresh].slice(-knowledge.maxEntries) });
    changed = true;
  };
  const alive = (id: string | null): Person | null => {
    const p = id ? people.get(id) : undefined;
    return p?.alive ? p : null;
  };

  const reports = arrivals.map((j): { town: string; items: readonly string[]; carrier: string | null } => ({ town: j.status === 'returned' ? j.originId : j.destinationId, items: j.news, carrier: j.personIds[0] ?? null }));
  for (const c of convoys) {
    reports.push({ town: c.toId, items: c.news, carrier: c.carrierId });
    const master = alive(c.carrierId);
    if (master) learn(master, (news[c.toId] ?? []).filter((x) => !c.news.includes(x)), null, { ...master.visited, [c.toId]: day });
  }
  const told = reports.filter((r) => r.items.length > 0);
  const innkeepers = told.length > 0
    ? groupBy(cast.people.filter((p) => p.alive && !p.journeyId && p.profession === 'innkeeper'), (p) => p.settlementId)
    : new Map<string, Person[]>();
  for (const { town, items, carrier } of told) {
    const known = news[town] ?? [];
    const fresh = current(items, published, day, maxAge).filter((x) => !known.includes(x));
    if (fresh.length === 0) continue;
    news[town] = newest([...known, ...fresh], published, travel.newsPerSettlement);
    for (const { id } of innkeepers.get(town) ?? []) if (id !== carrier) learn(people.get(id) as Person, fresh, carrier);
  }

  const packed = (town: string): string[] => newest(news[town] ?? [], published, travel.newsPerTrip);
  const caravans = trade.caravans.map((c) => {
    if (c.departDay !== day) return c;
    const master = alive(c.carrierId);
    if (master) learn(master, [], null, { ...master.visited, [c.fromId]: day });
    return { ...c, news: packed(c.fromId) };
  });
  const journeys = state.journeys.map((j) => (j.departDay === day ? { ...j, news: packed(j.originId) } : j));
  const retained = new Set([...Object.values(news).flat(), ...caravans.flatMap((c) => c.news), ...journeys.filter(underWay).flatMap((j) => j.news)]);
  const keep = <T>(items: Readonly<Record<string, T>>): Record<string, T> => Object.fromEntries(Object.entries(items).filter(([id]) => retained.has(id)));
  return {
    travel: { ...state, news, journeys, newsWitnesses: keep(state.newsWitnesses), newsPublishedDays: keep(published) },
    cast: changed ? { ...cast, people: [...people.values()] } : cast,
    trade: { ...trade, caravans }
  };
}
