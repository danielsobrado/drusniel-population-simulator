import { SimulatorError } from '../errors';
import { sortBy, unique } from '../numeric/collections';
import { peopleOf } from '../peoples/catalog';
import { delvedRegion } from '../peoples/regions';
import type { WorldModel } from '../world/model';

/** Which towns a scenario simulates. `delved` are those with a city or a hold in the rock. */
export type Scope =
  | { readonly type: 'pilot' | 'delved' | 'all' }
  | { readonly type: 'state' | 'province'; readonly id: string }
  | { readonly type: 'settlements'; readonly settlementIds: readonly string[] };

/** Every town that lives in the rock or keeps a hold there, with its region. */
export function delvedTowns(world: WorldModel): Map<string, string> {
  const { peoples } = world.config.rules;
  const out = new Map<string, string>();
  if (!peoples.regions) return out;
  for (const town of world.audit.settlements) {
    const region = delvedRegion(peoples, town.stateName, peopleOf(town, world.audit.identity, peoples));
    if (region) out.set(town.id, region);
  }
  return out;
}

export function resolveScope(world: WorldModel, scope: Scope, limit = Infinity): string[] {
  const { settlements } = world.audit;
  let ids: string[];
  switch (scope.type) {
    case 'all': ids = settlements.map((s) => s.id); break;
    case 'pilot': ids = world.pilot?.roles.map((r) => r.settlementId) ?? []; break;
    case 'delved': ids = [...delvedTowns(world).keys()]; break;
    case 'state': ids = settlements.filter((s) => s.stateId === scope.id).map((s) => s.id); break;
    case 'province': ids = settlements.filter((s) => s.provinceId === scope.id).map((s) => s.id); break;
    case 'settlements': ids = unique(scope.settlementIds); break;
  }
  const unknown = ids.filter((id) => !world.towns.has(id));
  if (unknown.length > 0) throw new SimulatorError('invalid_scope', `Unknown settlement ids: ${unknown.slice(0, 5).join(', ')}`);
  if (ids.length === 0) throw new SimulatorError('invalid_scope', `Scope ${scope.type} contains no settlements`);
  if (ids.length > limit) throw new SimulatorError('invalid_scope', `Scope has ${ids.length} settlements; the limit is ${limit}`);
  return sortBy(ids, (id) => world.towns.get(id)?.sourceId ?? 0);
}
