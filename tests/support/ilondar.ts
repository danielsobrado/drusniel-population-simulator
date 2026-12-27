import { readFileSync } from 'node:fs';
import config from '../../src/config/simulator.generated.json';
import { readAzgaarMap } from '../../src/library/world/azgaar';
import { buildWorld, type WorldModel } from '../../src/library/world/model';
import type { SimulatorConfig } from '../../src/library/world/types';

let world: WorldModel | null = null;

export const SETTINGS = config as unknown as SimulatorConfig;

/** Ilondar as the Lab ships it. */
export function ilondar(): WorldModel {
  world ??= buildWorld(readAzgaarMap(readFileSync(new URL('../../lab/public/ilondar.map.json', import.meta.url), 'utf8'), { mapId: 'ilondar-2026', name: 'Ilondar' }), SETTINGS);
  return world;
}
