import { spread } from '../people/knowledge';
import { applyExperience, inCharacter } from '../people/outlook';
import type { Cast, HistoryEvent, Incident, Trade } from '../simulation/types';
import type { Rules } from '../world/types';
import { linkCauses, stampLatest } from './causes';
import { onTimelines, record, withOrigins, type RecordOptions } from './recorder';

/**
 * Records what happened and lets it touch people: their latest events and timelines, what they learn and how it changes
 * them. A month and an intervention both go through here, and so reach just as far.
 */
export function chronicle(
  incidents: readonly Incident[],
  cast: Cast,
  trade: Trade,
  seq: number,
  day: number,
  rules: Rules,
  options: RecordOptions = {}
): { cast: Cast; trade: Trade; events: HistoryEvent[] } {
  if (incidents.length === 0) return { cast, trade: inCharacter(trade, cast), events: [] };
  const { history, people } = rules.simulation;
  const at = new Map(incidents.map((incident, i) => [incident, `event:${seq + i}`]));
  const events = linkCauses(incidents.map((incident, i) => {
    const event = record(incident, seq + i, day, history, options);
    const cause = incident.because && at.get(incident.because);
    return cause ? { ...event, causedBy: [...event.causedBy, cause] } : event;
  }), cast);
  let next = stampLatest(cast, events, history.recentEvents);
  next = onTimelines(next, events, history.timelineMinImportance);
  next = withOrigins(next, incidents, events);
  next = applyExperience(next, events, people.experience);
  return { cast: spread(next, events, day, people.knowledge, rules.peoples.profiles ?? {}), trade: inCharacter(trade, next), events };
}
