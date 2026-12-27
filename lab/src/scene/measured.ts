/** What `npm run measure:houses` has to measure, and what its result depends on. */
import type { HouseRecipe } from '@drusniel/procedural-house';
import { createHouseRecipe } from '@drusniel/procedural-house/presets';
import { dependencies } from '../../package.json';
import { DRESSING, overridden } from '../town/dressing';
import { designsFor, houseCatalogue } from './providers/catalogue';

export function housesToMeasure(): { readonly key: string; readonly recipe: HouseRecipe }[] {
  const known = houseCatalogue().map((d) => d.id);
  const props = [...DRESSING.plaza.props, ...DRESSING.lanterns.props].filter((id) => known.includes(id));
  return Object.entries(DRESSING.realms).flatMap(([realm, { houses }]) =>
    [...new Set([...Object.keys(DRESSING.buildings).flatMap((kind) => designsFor(kind, houses)), ...props])]
      .map((id) => ({ key: `${realm}|${id}`, recipe: overridden('houses', realm, createHouseRecipe(id)) })));
}

export const measuredFor = (): { readonly library: string; readonly overrides: unknown } =>
  ({ library: dependencies['@drusniel/procedural-house'], overrides: DRESSING.overrides.houses });
