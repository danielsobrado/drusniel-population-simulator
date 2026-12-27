import { indexBy } from '../numeric/collections';
import type { HistoryEvent, ScenarioState } from '../simulation/types';
import { eventNumber } from './recorder';

/** What in the history cannot be, by the people and places it tells of. */
export function checkHistory(events: Iterable<HistoryEvent>, state: ScenarioState): string[] {
  const people = indexBy(state.cast.people, (p) => p.id);
  const towns = new Set([...state.settlements.map((s) => s.settlementId), ...state.trade.markets.map((m) => m.centerSettlementId)]);
  const routes = new Set([...state.trade.routes, ...state.travel.routes].map((r) => r.id));
  const problems: string[] = [];
  for (const e of events) {
    for (const { personId } of e.participants) {
      const person = people.get(personId);
      if (!person) problems.push(`${e.id}: unknown person ${personId}`);
      else if (e.day < person.birthDay) problems.push(`${e.id}: ${personId} takes part before being born`);
      else if (person.deathDay !== null && e.day > person.deathDay) problems.push(`${e.id}: ${personId} takes part after dying`);
    }
    if (e.settlementId && !towns.has(e.settlementId)) problems.push(`${e.id}: unknown settlement ${e.settlementId}`);
    if (e.routeId && !routes.has(e.routeId)) problems.push(`${e.id}: unknown route ${e.routeId}`);
    if (e.causedBy.some((c) => eventNumber(c) >= e.seq)) problems.push(`${e.id}: caused by a later event`);
  }
  return problems;
}
