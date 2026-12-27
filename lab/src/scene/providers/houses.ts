/** Houses, shops and props from @drusniel/procedural-house, found by what they are used for. */
import { createFootprint, type HouseRecipe } from '@drusniel/procedural-house';
import { createHouseRecipe, HOUSE_PRESETS } from '@drusniel/procedural-house/presets';
import {
  createGroundContact, createHouse, createHouseBuilder, createHouseCrowd, HOUSE_LOOKS, HOUSE_SHADOW_LAYER, HOUSE_WEATHER, houseLook, setHouseTextureBase,
  type HouseBuilder, type HouseCopy, type HouseCrowd, type HouseLookId, type HouseObject
} from '@drusniel/procedural-house/three';
import type { DirectionalLight, Object3D } from 'three/webgpu';
import { DRESSING, overridden, type BuildingLook } from '../../town/dressing';
import type { Extent } from '../../town/layout';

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

export const HOUSE_LOOK_LIST = Object.entries(HOUSE_LOOKS).map(([id, { label }]) => ({ id, label }));

export interface BuiltDesign {
  readonly id: string;
  readonly house: HouseObject;
  readonly extent: Extent;
}

export class HouseProvider {
  private readonly builder: HouseBuilder;
  private readonly built = new Map<string, Promise<BuiltDesign>>();

  public constructor(workers: number) {
    // The package leaves the grain of its stone to whoever serves the page, which need not be at the root of its site.
    setHouseTextureBase(new URL('textures/', document.baseURI).href);
    this.builder = createHouseBuilder({
      createWorker: () => new Worker(new URL('@drusniel/procedural-house/worker', import.meta.url), { type: 'module' }),
      workers,
      store: { name: 'drusniel-population-houses' }
    });
  }

  /** Builds a design once, however many stand in however many towns. */
  public design(id: string, realm: string, near: boolean): Promise<BuiltDesign> {
    const key = `${realm}|${id}|${near}`;
    const known = this.built.get(key);
    if (known) return known;
    const recipe = overridden('houses', realm, createHouseRecipe(id));
    const made = createHouse(recipe, { builder: this.builder, levels: near ? ['near', 'middle', 'far'] : ['middle', 'far'] }).then((house): BuiltDesign => {
      const { min, max } = house.meshes[0].bounds;
      return { id, house, extent: { minX: min[0], maxX: max[0], minZ: min[2], maxZ: max[2] } };
    });
    this.built.set(key, made);
    made.catch(() => this.built.delete(key));
    return made;
  }

  public crowd({ house }: BuiltDesign, copies: readonly HouseCopy[]): HouseCrowd {
    return createHouseCrowd(house, copies, { contact: createGroundContact(createFootprint(house.meshes[0])) });
  }

  public lightWith(sun: DirectionalLight): void {
    sun.shadow.camera.layers.enable(HOUSE_SHADOW_LAYER);
  }

  public setWeather({ dusk, snow, wet, soil }: { readonly dusk: number; readonly snow: number; readonly wet: number; readonly soil: string }): void {
    HOUSE_WEATHER.set({ dusk, snow, wet });
    HOUSE_WEATHER.soilColor.value.set(soil);
  }

  public setLook(id: string): void {
    if (id in HOUSE_LOOKS) HOUSE_WEATHER.set(houseLook(id as HouseLookId));
  }

  public dispose(): void {
    this.builder.dispose();
    for (const made of this.built.values()) void made.then(({ house }) => house.dispose(), () => undefined);
    this.built.clear();
  }
}

export type { HouseCrowd, Object3D };
