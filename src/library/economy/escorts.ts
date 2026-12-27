import { sumOf } from '../numeric/python';
import { createBusiness } from '../simulation/businesses';
import type { Route, SettlementState, Society } from '../simulation/types';
import type { Settings } from '../world/types';

export const ESCORTS = 'caravan-guard';

/** A town keeps as many companies of caravan guards as its traders ask for. The same object comes back when nothing changed. */
export function resizeEscorts(town: SettlementState, routes: readonly Route[], config: Settings): Society {
  const { escorts } = config;
  const { society } = town;
  const wanted = Math.ceil(sumOf(routes.filter((r) => r.settlementId === town.settlementId), (r) => r.guardsWanted) / escorts.staff);
  const current = society.businesses.filter((b) => b.kind === ESCORTS);
  if (current.length === wanted) return society;
  const keep = current.slice(0, wanted);
  for (let n = keep.length + 1; n <= wanted; n += 1) {
    keep.push(createBusiness({
      id: `business:azgaar-burg:${town.sourceId}:${ESCORTS}:${n}`,
      settlementId: town.settlementId,
      kind: ESCORTS,
      name: `${town.name} ${escorts.label} ${n}`,
      sector: 'security',
      profession: escorts.profession,
      staff: escorts.staff,
      wage: escorts.wage,
      evidence: 'Hired to escort caravans on the roads to market'
    }));
  }
  return { ...society, businesses: [...society.businesses.filter((b) => b.kind !== ESCORTS), ...keep] };
}
