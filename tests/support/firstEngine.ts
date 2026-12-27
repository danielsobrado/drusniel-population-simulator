/** The scenarios that were compared, state by state and event by event, with the engine in Python that this one replaces. */
import { digest } from '../../src/library/numeric/canonical';
import { apply, withPast, type Command } from '../../src/library/simulation/commands';
import { baselineState } from '../../src/library/simulation/engine';
import { findKin } from '../../src/library/simulation/outlaws';
import { readyRules } from '../../src/library/simulation/rules';
import { resolveScope, type Scope } from '../../src/library/simulation/scope';
import type { HistoryEvent } from '../../src/library/simulation/types';
import type { Rules } from '../../src/library/world/types';
import { ilondar } from './ilondar';

export interface Case {
  readonly name: string;
  readonly scope: Scope;
  readonly seed: number;
  /** `kin` without links finds them, as the outlaws of a camp turn out to have family. */
  readonly commands: readonly (Command | { readonly op: 'find-kin' })[];
}

export const CASES: readonly Case[] = [
  { name: 'three towns, six years', scope: { type: 'pilot' }, seed: 1212, commands: [30, 330, 720, 1080].map((days) => ({ op: 'advance', days })) },
  { name: 'a state of 23 towns, two years', scope: { type: 'state', id: 'region:azgaar-state:6' }, seed: 5, commands: [30, 330, 360].map((days) => ({ op: 'advance', days })) },
  { name: 'camps and their kin', scope: { type: 'pilot' }, seed: 9, commands: [{ op: 'camps' }, { op: 'find-kin' }, { op: 'advance', days: 360 }] }
];

/** Digests of the state and of what happened, after the start and after every command. */
export function playCase({ scope, seed, name, commands }: Case, givenRules: Rules): string[] {
  const rules = readyRules(givenRules);
  let { state, events } = withPast(baselineState(ilondar(), { scenarioId: name, settlementIds: resolveScope(ilondar(), scope), seed, startYear: 1212, rules }), rules);
  const out = [digest([state, events])];
  const all: HistoryEvent[] = [...events];
  for (const command of commands) {
    const orphans = new Set(all.filter((e) => e.kind === 'lost-parent').flatMap((e) => e.participants.map((p) => `${p.personId}|${e.facts.relation}`)));
    ({ state, events } = apply(state, command.op === 'find-kin' ? { op: 'kin', links: findKin(state, rules, orphans) } : command, rules));
    all.push(...events);
    out.push(digest([state, events]));
  }
  return out;
}
