import { minBy } from '../numeric/collections';
import { distance, roundHalfUp } from '../numeric/python';
import type { WorldModel } from '../world/model';
import type { TownRecord } from '../world/types';

/** Country people within `radius` for whom this is the nearest town of the whole map. */
export function hinterlandOf(world: WorldModel, town: TownRecord, radius: number): { people: number; cells: number } {
  const place = [town.x, town.y];
  const near = world.audit.settlements.filter((o) => distance([o.x, o.y], place) <= 2 * radius);
  let points = 0;
  let cells = 0;
  for (const cell of world.document.pack.cells) {
    const people = cell.pop ?? 0;
    if (people <= 0 || (cell.h ?? 0) < 20 || distance(cell.p, place) > radius) continue;
    if (minBy(near, (o) => [distance(cell.p, [o.x, o.y]), o.sourceId])?.id !== town.id) continue;
    points += people;
    cells += 1;
  }
  return { people: roundHalfUp(points * world.audit.sourceSettings.ruralInhabitantsPerPoint), cells };
}
