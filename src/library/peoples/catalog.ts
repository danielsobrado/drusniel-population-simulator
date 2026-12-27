import { SimulatorError } from '../errors';
import { mapValues, sorted } from '../numeric/collections';
import { isClose, sum } from '../numeric/python';
import { Random } from '../numeric/random';
import { cultureSource } from '../world/ids';
import type { MapIdentity, Rules, Settings, TownRecord } from '../world/types';
import { regionWeights } from './regions';
import type { Assignment, CivicIdentity, Identity, Upbringing } from './types';

export const NEUTRAL = 'unspecified';

export function profileKey(identity: Pick<CivicIdentity, 'cultureId' | 'cultureSeedId'> | null | undefined): string | null {
  return identity ? identity.cultureId || identity.cultureSeedId : null;
}

/** Whether the canonical peoples are meant for this map. */
function applies(peoples: Settings, world: MapIdentity): boolean {
  const name = (world.sourceMapName ?? '').trim().toLowerCase();
  return (peoples.mappedMapIds ?? []).includes(world.mapId) && (peoples.mapNames ?? []).some((n: string) => n.toLowerCase() === name);
}

export function peopleOf(record: TownRecord, world: MapIdentity, peoples: Settings): string | null {
  return applies(peoples, world) ? (peoples.sourceMappings?.[cultureSource(record.cultureId)] ?? null) : null;
}

export function settlementIdentity(record: TownRecord, world: MapIdentity, rules: Rules): [CivicIdentity, Record<string, number>] {
  const { peoples } = rules;
  const explicit: Assignment = peoples.assignments?.[record.id] ?? {};
  let key = peopleOf(record, world, peoples);
  if ('cultureId' in explicit || 'cultureSeedId' in explicit) key = explicit.cultureId || explicit.cultureSeedId || null;
  const definition: Settings = (key && peoples.cultures?.[key]) || {};
  const own = definition.ancestryWeights ?? (definition.status === 'seed' ? { [definition.ancestry]: 1 } : null);
  const local = key ? regionWeights(peoples, record.stateName, key) : null;
  const weights = explicit.ancestryWeights || local || own || { [NEUTRAL]: 1 };
  return [
    {
      cultureId: definition.status === 'core' ? key : null,
      cultureSeedId: definition.status === 'seed' ? key : null,
      polityId: explicit.polityId !== undefined ? explicit.polityId : record.stateId,
      faithId: explicit.faithId !== undefined ? explicit.faithId : record.faithId
    },
    weights
  ];
}

export function chooseAncestry(weights: Readonly<Record<string, number>>, seed: number, personId: string): string {
  const positive = sorted(Object.keys(weights).filter((key) => weights[key] > 0));
  if (positive.length === 0) return NEUTRAL;
  return new Random(`${seed}:${personId}:ancestry`).weighted(positive, positive.map((key) => weights[key]));
}

export function personIdentity(
  ancestry: string,
  learned: Pick<CivicIdentity, 'cultureId' | 'cultureSeedId'> & { readonly faithId?: string | null },
  home: CivicIdentity,
  settlementId: string | null,
  householdId: string | null
): { identity: Identity; upbringing: Upbringing } {
  const { cultureId, cultureSeedId } = learned;
  return {
    identity: { ancestryId: ancestry, cultureId, cultureSeedId, polityId: home.polityId, faithId: learned.faithId ?? null },
    upbringing: { cultureId, cultureSeedId, settlementId, householdId }
  };
}

/** The rules with peoples set by hand for some towns. */
export function assignPeoples(rules: Rules, assignments: Readonly<Record<string, Assignment>>, settlementIds: readonly string[]): Rules {
  const { peoples } = rules;
  const refuse = (message: string): never => {
    throw new SimulatorError('invalid_assignment', message);
  };
  const rows = mapValues(assignments, (row, id) => {
    if (!settlementIds.includes(id)) refuse(`Settlement ${id} is outside the scenario scope`);
    if (row.cultureId && row.cultureSeedId) refuse(`${id} needs one culture or one culture seed`);
    for (const [field, status] of [['cultureId', 'core'], ['cultureSeedId', 'seed']] as const) {
      const key = row[field];
      if (key != null && peoples.cultures[key]?.status !== status) refuse(`Unknown ${field} ${key}`);
    }
    if (row.ancestryWeights) {
      const weights = row.ancestryWeights;
      const known = Object.entries(weights).every(([key, value]) => key in peoples.ancestries && value >= 0 && value <= 1);
      if (!known || !isClose(sum(Object.values(weights)), 1, 1e-9, 1e-6)) refuse(`${id} needs known ancestries whose weights add up to one`);
    }
    return row;
  });
  return { ...rules, peoples: { ...peoples, assignments: rows } };
}
