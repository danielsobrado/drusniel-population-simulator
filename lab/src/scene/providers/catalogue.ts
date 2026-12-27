/** The designs of @drusniel/procedural-house, found by what they are used for. */
import type { HouseRecipe } from '@drusniel/procedural-house';
import { createHouseRecipe, HOUSE_PRESETS } from '@drusniel/procedural-house/presets';
import { DRESSING, type BuildingLook } from '../../town/dressing';

export interface Design {
  readonly id: string;
  readonly region: string | null;
  readonly use: string | null;
}

let known: readonly Design[] | null = null;

/** Every design of the installed version with whose house it is and what for. */
export function houseCatalogue(): readonly Design[] {
  known ??= HOUSE_PRESETS.map(({ id }) => {
    const { context } = createHouseRecipe(id) as HouseRecipe & { context?: { region?: string; use?: string } };
    return { id, region: context?.region ?? null, use: context?.use ?? null };
  });
  return known;
}

/** Designs for a kind of building: of the realm first, by its uses in their order; designs named after a wished word come first. */
export function designsFor(kind: string, regions: readonly string[], catalogue = houseCatalogue()): string[] {
  const look: BuildingLook = DRESSING.buildings[kind] ?? DRESSING.buildings.home;
  const named = (id: string): number => {
    const at = (look.words ?? []).findIndex((word) => id.includes(word));
    return at < 0 ? Infinity : at;
  };
  for (const region of [...regions, null]) {
    const own = catalogue.filter((d) => d.region === region);
    for (const use of look.uses) {
      const fitting = own.filter((d) => d.use === use).map((d) => d.id);
      if (fitting.length > 0) return fitting.map((id, i) => ({ id, i })).sort((a, b) => named(a.id) - named(b.id) || a.i - b.i).map((d) => d.id).slice(0, look.variety);
    }
  }
  return ['house-cottage'].filter((id) => catalogue.some((d) => d.id === id)).concat(catalogue[0]?.id ?? []).slice(0, 1);
}

/** The first wish that the library knows. */
export const firstKnown = (wishes: readonly string[], ids: readonly string[]): string | null => wishes.find((id) => ids.includes(id)) ?? null;
