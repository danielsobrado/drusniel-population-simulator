/** What the player does with people, as part of the history. */
import { MET, onTimelines, record } from '../history/recorder';
import { unique } from '../numeric/collections';
import type { Rules } from '../world/types';
import { remember } from './news';
import type { HistoryEvent, Incident, ScenarioState, TravelState } from './types';

export interface Changed {
  readonly state: ScenarioState;
  readonly events: readonly HistoryEvent[];
}

/** What happened at once becomes the talk of its town. */
export function toldInTown(travel: TravelState, events: readonly HistoryEvent[], rules: Rules): TravelState {
  const { knowledge } = rules.simulation.people;
  return remember(travel, events, knowledge.rumourMinImportance ?? knowledge.minImportance, rules.simulation.travel.newsPerSettlement);
}

export function playerEvents(state: ScenarioState, incidents: readonly Incident[], rules: Rules): Changed {
  if (incidents.length === 0) return { state, events: [] };
  const { history } = rules.simulation;
  const events = incidents.map((incident, i) => record(incident, state.historySeq + i, state.date.day, history, { source: 'player', precision: 'day' }));
  return {
    events,
    state: {
      ...state,
      cast: onTimelines(state.cast, events, history.timelineMinImportance),
      travel: toldInTown(state.travel, events, rules),
      historySeq: state.historySeq + events.length
    }
  };
}

/** The player has met these people for the first time. The dead and unknown are passed over. */
export function meet(state: ScenarioState, ids: Iterable<string>, rules: Rules): Changed {
  const people = new Map(state.cast.people.filter((p) => p.alive).map((p) => [p.id, p]));
  return playerEvents(state, unique(ids).flatMap((id): Incident[] => {
    const p = people.get(id);
    return p ? [{ kind: MET, person: id, role: 'met', message: `${p.name} ${p.family} met a traveller`, settlementId: p.settlementId }] : [];
  }), rules);
}
