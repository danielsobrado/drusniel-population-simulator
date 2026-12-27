import { Random } from '../numeric/random';
import type { TravelPath } from '../world/paths';
import type { Settings } from '../world/types';

/** A storm or closed road, the same for everybody who comes to this stretch in the same week. */
export function routeDelay(route: TravelPath, seed: number, day: number, config: Settings): { kind: 'storm' | 'road-closure'; days: number } | null {
  const sea = route.mode === 'sea' || route.mode === 'mixed';
  const kind = sea ? 'storm' : 'road-closure';
  const chance = (sea ? config.stormChance : config.closureChance) ?? 0;
  const corridor = route.sourceRouteIds[0] ?? route.id;
  return new Random(`${seed}:${corridor}:${Math.floor(day / 7)}:${kind}`).random() < chance ? { kind, days: config.delays[kind] } : null;
}
