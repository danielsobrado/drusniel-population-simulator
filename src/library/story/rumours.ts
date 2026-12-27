/** What is talked about: every piece of news that a town still tells, how far it has come, and who has heard it. */
import { sortBy } from '../numeric/collections';
import type { Simulation } from '../simulation/session';
import type { HistoryEvent, ScenarioState } from '../simulation/types';

export interface Rumour {
  readonly event: HistoryEvent;
  /** Towns that talk of it, the one it happened in first. */
  readonly towns: readonly string[];
  /** On its way to these towns, with a caravan or travellers. */
  readonly heading: readonly { readonly to: string; readonly arriveDay: number }[];
  /** Named people who have it second-hand. */
  readonly heard: number;
}

function carried(state: ScenarioState): Map<string, { to: string; arriveDay: number }[]> {
  const out = new Map<string, { to: string; arriveDay: number }[]>();
  const add = (news: readonly string[], to: string, arriveDay: number): void => {
    for (const id of news) out.set(id, [...(out.get(id) ?? []), { to, arriveDay }]);
  };
  for (const c of state.trade.caravans) add(c.news, c.toId, c.arriveDay);
  for (const j of state.travel.journeys) if (j.arriveDay > state.date.day) add(j.news, j.status === 'returning' ? j.originId : j.destinationId, j.arriveDay);
  return out;
}

/** The latest first. */
export function rumoursOf(sim: Simulation): Rumour[] {
  const { state, history } = sim;
  const towns = new Map<string, string[]>();
  for (const [town, news] of Object.entries(state.travel.news)) for (const id of news) towns.set(id, [...(towns.get(id) ?? []), town]);
  const heard = new Map<string, number>();
  for (const p of state.cast.people) if (p.alive) for (const k of p.knowledge) heard.set(k.eventId, (heard.get(k.eventId) ?? 0) + 1);
  const onRoad = carried(state);
  const events = history.many(towns.keys());
  return sortBy(events, (e) => -e.seq).map((event) => {
    const told = towns.get(event.id) ?? [];
    const heading = (onRoad.get(event.id) ?? []).filter((x) => !told.includes(x.to));
    return { event, towns: sortBy(told, (t) => t !== event.settlementId), heading, heard: heard.get(event.id) ?? 0 };
  });
}
