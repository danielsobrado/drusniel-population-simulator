/** Houses, shops and props from @drusniel/procedural-house, found by what they are used for. */
import { createFootprint } from '@drusniel/procedural-house';
import { createHouseRecipe } from '@drusniel/procedural-house/presets';
import {
  createGroundContact, createHouse, createHouseBuilder, HOUSE_LOOKS, HOUSE_SHADOW_LAYER, HOUSE_WEATHER, houseLook, setHouseTextureBase,
  type GroundContact, type HouseBuilder, type HouseCopy, type HouseLookId, type HouseObject
} from '@drusniel/procedural-house/three';
import type { DirectionalLight, Scene, WebGPURenderer } from 'three/webgpu';
import { HouseCrowd } from '../HouseCrowd';
import { HouseShadows } from '../HouseShadows';
import { restingWorker } from '../restingWorker';
import extents from '../../config/extents.generated.json';
import { overridden } from '../../town/dressing';
import type { Extent } from '../../town/layout';

export const HOUSE_LOOK_LIST = Object.entries(HOUSE_LOOKS).map(([id, { label }]) => ({ id, label }));

export interface BuiltDesign {
  readonly id: string;
  readonly house: HouseObject;
  readonly extent: Extent;
  readonly contact: GroundContact;
}

/** Megabytes of built houses the browser keeps. A town at high quality has 300, and one that does not fit is built anew at each visit. */
const KEPT = 1200;

type Bounds = HouseObject['meshes'][number]['bounds'];
const extentOf = ({ min, max }: Bounds): Extent => ({ minX: min[0], maxX: max[0], minZ: min[2], maxZ: max[2] });

/** How large a design is, before it is built: measured by `npm run measure:houses`. */
export function knownExtent(id: string, realm: string, near: boolean): Extent | null {
  const sizes = (extents.sizes as Readonly<Record<string, readonly number[]>>)[`${realm}|${id}`];
  if (!sizes) return null;
  const [minX, maxX, minZ, maxZ] = near || sizes.length === 4 ? sizes : sizes.slice(4);
  return { minX, maxX, minZ, maxZ };
}

/** The numbers of a house are in its geometry now; the copy it was delivered as goes. */
function dropDelivery({ meshes }: HouseObject): void {
  for (const { parts } of meshes) {
    for (const part of parts as unknown as Record<string, unknown>[]) for (const [key, value] of Object.entries(part)) if (ArrayBuffer.isView(value)) delete part[key];
  }
}

export class HouseProvider {
  private readonly builder: HouseBuilder;
  private shadows: HouseShadows | null = null;
  private readonly built = new Map<string, Promise<BuiltDesign>>();

  public constructor(workers: number) {
    // The package leaves the grain of its stone to whoever serves the page, which need not be at the root of its site.
    setHouseTextureBase(new URL('textures/', document.baseURI).href);
    this.builder = createHouseBuilder({
      createWorker: () => restingWorker(() => new Worker(new URL('@drusniel/procedural-house/worker', import.meta.url), { type: 'module' })),
      workers,
      store: { name: 'drusniel-population-houses', megabytes: KEPT }
    });
  }

  /** Builds a design once, however many stand in however many towns. */
  public design(id: string, realm: string, near: boolean): Promise<BuiltDesign> {
    const key = `${realm}|${id}|${near}`;
    const known = this.built.get(key);
    if (known) return known;
    const recipe = overridden('houses', realm, createHouseRecipe(id));
    const made = createHouse(recipe, { builder: this.builder, levels: near ? ['near', 'middle', 'far'] : ['middle', 'far'] }).then((house): BuiltDesign => {
      const contact = createGroundContact(createFootprint(house.meshes[0]));
      dropDelivery(house);
      return { id, house, extent: extentOf(house.meshes[0].bounds), contact };
    });
    this.built.set(key, made);
    made.catch(() => this.built.delete(key));
    return made;
  }

  public crowd({ house, contact }: BuiltDesign, copies: readonly HouseCopy[]): HouseCrowd {
    const crowd = new HouseCrowd(house, copies, contact.mesh);
    this.shadows?.add(crowd);
    return crowd;
  }

  public takeDown(crowd: HouseCrowd): void {
    this.shadows?.remove(crowd);
    crowd.dispose();
  }

  public lightWith(sun: DirectionalLight, scene: Scene): void {
    sun.shadow.camera.layers.enable(HOUSE_SHADOW_LAYER);
    this.shadows = new HouseShadows(sun);
    scene.add(this.shadows.cover);
  }

  /** Houses that were hidden are seen now, or the other way round. */
  public shownChanged(): void {
    this.shadows?.refresh();
  }

  /** Before every picture, once the sun stands where it will. */
  public castShadows(renderer: WebGPURenderer): void {
    this.shadows?.update(renderer);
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
    this.shadows?.dispose();
    for (const made of this.built.values()) {
      void made.then(({ house, contact }) => {
        house.dispose();
        contact.dispose();
      }, () => undefined);
    }
    this.built.clear();
  }
}

export type { HouseCrowd };
