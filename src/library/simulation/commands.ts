/** Every change to a scenario is a command. The same commands from the same start lead to the same state and history. */
import { withBackstory } from '../people/backstory';
import type { Rules } from '../world/types';
import { advance } from './engine';
import { intervene, type Intervention } from './interventions';
import { foundCamps, slay, tieKin, type KinLink } from './outlaws';
import { meet, type Changed } from './player';
import { avenge, layBlame, type BlameCase } from './reckoning';
import type { Frame, HistoryEvent, ScenarioState } from './types';

export type Command =
  | { readonly op: 'advance'; readonly days: number }
  | { readonly op: 'intervene'; readonly spec: Intervention }
  | { readonly op: 'met' | 'slain'; readonly people: readonly string[] }
  | { readonly op: 'camps' }
  | { readonly op: 'kin'; readonly links: readonly KinLink[] }
  | { readonly op: 'blamed'; readonly cases: readonly BlameCase[] }
  | { readonly op: 'avenge'; readonly sworn: readonly (readonly [string, string])[] };

export interface Applied extends Changed {
  readonly frames: readonly Frame[];
}

/** Gives everybody on record a past who has none. */
export function withPast(state: ScenarioState, rules: Rules): Changed {
  const { cast, events } = withBackstory(state.cast, state.historySeq, state.date.day, state.settlements, rules, state.seed);
  return { state: events.length === 0 && cast === state.cast ? state : { ...state, cast, historySeq: state.historySeq + events.length }, events };
}

function changed(state: ScenarioState, command: Exclude<Command, { op: 'advance' }>, rules: Rules): Changed {
  switch (command.op) {
    case 'intervene': return intervene(state, command.spec, rules);
    case 'met': return meet(state, command.people, rules);
    case 'slain': return slay(state, command.people, rules);
    case 'camps': return foundCamps(state, rules);
    case 'kin': return { state: tieKin(state, command.links), events: [] };
    case 'blamed': return layBlame(state, command.cases, rules);
    case 'avenge': return avenge(state, command.sworn, rules);
  }
}

export function apply(state: ScenarioState, command: Command, rules: Rules): Applied {
  if (command.op !== 'advance') return { ...changed(state, command, rules), frames: [] };
  const next = advance(state, command.days, rules);
  const events: HistoryEvent[] = next.frames.flatMap((f) => f.events);
  return { ...next, events };
}
