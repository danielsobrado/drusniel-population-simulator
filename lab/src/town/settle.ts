/**
 * Makes room for a town in a grown valley: levels the ground, treads the streets, and takes out what grows where houses
 * stand. It works on the plain numbers a valley is delivered as, before the valley library draws them.
 */
import { groundHeight, PLACEMENT_STRIDE, type GroundMap, type PathMap, type ValleyMeshes, type ValleyRecipe } from '@drusniel/procedural-valleys';
import type { TownLayout } from './layout';
import { Nearby } from './Nearby';
import { PLAZA, STREET_HALF } from './streets';

/** Metres over which level ground goes over into the valley's own. */
const BLEND = 34;
/** Metres from the floor of a cavern with a town in it to its roof. */
const CAVERN = 78;
/** Cells of the street picture a metre. */
const PATH_CELLS = 3;

const smooth = (t: number): number => t * t * (3 - 2 * t);
/** Whether a place is farther than so many metres from the middle. Asked for millions of places, where `Math.hypot` takes most of the time. */
const beyond = (x: number, z: number, metres: number): boolean => x * x + z * z > metres * metres;
const clamp = (t: number): number => Math.min(1, Math.max(0, t));

/** The recipe of a valley wide and calm enough for a town of this size. Its stream would run through the houses, so it has none. */
export function recipeForTown(recipe: ValleyRecipe, reach: number, trees: number): ValleyRecipe {
  const size = Math.max(recipe.land.size, Math.ceil((reach * 2 + BLEND * 2 + 40) / 20) * 20);
  const { path: _, ...rest } = recipe;
  // The rock above a cavern hangs over the towers, not into them.
  const roof = (recipe.land.roof ?? 0) > 0 ? { roof: Math.max(recipe.land.roof!, CAVERN) } : {};
  return {
    ...rest,
    land: { ...recipe.land, ...roof, size, length: size, stream: 0, sea: 0, step: 0, floorWidth: Math.max(recipe.land.floorWidth, reach * 1.7), meander: Math.min(recipe.land.meander, 10) },
    planting: { ...recipe.planting, treeDensity: recipe.planting.treeDensity * trees, clearing: Math.max(recipe.planting.clearing, reach * 1.6) }
  };
}

/** Rough edges for what feet have worn, without a pattern. */
const fray = (x: number, z: number): number => (Math.sin(x * 1.7 + z * 0.9) + Math.sin(z * 2.3 - x * 1.1) + Math.sin((x + z) * 4.1)) * 0.14;

function level(ground: GroundMap, reach: number): { ground: GroundMap; height: number } {
  const { resolution, rows, size, length, originX, originZ } = ground;
  const form = ground.form.slice();
  const [stepX, stepZ] = [size / (resolution - 1), length / (rows - 1)];
  // The mean of the middle, so that as much is cut as is filled.
  let height = 0;
  for (let i = 0; i < 16; i += 1) height += groundHeight(ground, Math.sin((i * Math.PI) / 8) * reach * 0.5, Math.cos((i * Math.PI) / 8) * reach * 0.5) / 16;
  const heights = new Float32Array(resolution * rows);
  let [lowest, highest] = [Infinity, -Infinity];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < resolution; c += 1) {
      const i = r * resolution + c;
      const [x, z] = [originX + c * stepX, originZ + r * stepZ];
      const far = Math.sqrt(x * x + z * z);
      const share = smooth(clamp((far - reach - 6) / BLEND));
      heights[i] = height + (form[i * 4] + form[i * 4 + 1] - height) * share;
      lowest = Math.min(lowest, heights[i]);
      highest = Math.max(highest, heights[i]);
    }
  }
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < resolution; c += 1) {
      const i = r * resolution + c;
      if (beyond(originX + c * stepX, originZ + r * stepZ, reach + 8 + BLEND)) continue;
      const [w, e] = [heights[r * resolution + Math.max(0, c - 1)], heights[r * resolution + Math.min(resolution - 1, c + 1)]];
      const [n, s] = [heights[Math.max(0, r - 1) * resolution + c], heights[Math.min(rows - 1, r + 1) * resolution + c]];
      const whole = Math.floor(heights[i]);
      form[i * 4] = whole;
      form[i * 4 + 1] = heights[i] - whole;
      form[i * 4 + 2] = (w - e) / (2 * stepX);
      form[i * 4 + 3] = (n - s) / (2 * stepZ);
    }
  }
  return { ground: { ...ground, form, lowest, highest }, height };
}

function clearGrass(ground: GroundMap, near: Nearby, reach: number): GroundMap {
  const { resolution, rows, size, length, originX, originZ } = ground;
  const surface = ground.surface.slice();
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < resolution; c += 1) {
      const [x, z] = [originX + (c * size) / (resolution - 1), originZ + (r * length) / (rows - 1)];
      if (beyond(x, z, reach + 8)) continue;
      const off = Math.min(near.street(x, z), near.wall(x, z));
      const i = (r * resolution + c) * 4 + 3;
      surface[i] *= clamp((off - 0.2) / 1.6) * 0.75;
    }
  }
  return { ...ground, surface };
}

function treadStreets({ size, length, originX, originZ }: GroundMap, near: Nearby, reach: number, color: string): PathMap {
  const [columns, rows] = [Math.min(1024, Math.round(size * PATH_CELLS)), Math.min(1024, Math.round(length * PATH_CELLS))];
  const values = new Uint8Array(columns * rows);
  for (let r = 0; r < rows; r += 1) {
    const z = originZ + ((r + 0.5) * length) / rows;
    for (let c = 0; c < columns; c += 1) {
      const x = originX + ((c + 0.5) * size) / columns;
      if (beyond(x, z, reach + 14)) continue;
      const rough = fray(x, z);
      const street = 1 - clamp((near.street(x, z) + rough + 0.7) / 0.9);
      // The strip that feet and rain wear round every house.
      const yard = street >= 0.55 ? 0 : 0.55 * (1 - clamp((near.wall(x, z) + rough) / 1.3));
      values[r * columns + c] = Math.round(255 * Math.max(street, yard));
    }
  }
  return { columns, rows, values, color };
}

/** Bytes of a map over the land, set to 0 inside the town. */
function wiped(map: { readonly columns: number; readonly rows: number; readonly values: Uint8Array }, { size, length, originX, originZ }: GroundMap, reach: number): Uint8Array {
  const { columns, rows } = map;
  const values = map.values.slice();
  const stride = values.length / (columns * rows);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      if (!beyond(originX + ((c + 0.5) * size) / columns, originZ + ((r + 0.5) * length) / rows, reach)) values.fill(0, (r * columns + c) * stride, (r * columns + c + 1) * stride);
    }
  }
  return values;
}

/** Metres that each kind of growth keeps from walls and from streets. */
const ROOM = { tree: [6, 2.6], shrub: [2.2, 1], plant: [0.7, 0.3] } as const;

export function settleTown(meshes: ValleyMeshes, layout: TownLayout, street: string): { readonly meshes: ValleyMeshes; readonly height: number } {
  const { valley, layers } = meshes;
  const reach = Math.max(layout.reach, PLAZA);
  const near = new Nearby(layout);
  const levelled = level(valley.ground, reach);
  const ground = clearGrass(levelled.ground, near, reach);
  const before = valley.ground;
  const keeps = (kind: keyof typeof ROOM, x: number, z: number): boolean => {
    if (beyond(x, z, reach + 8)) return true;
    const [walls, streets] = ROOM[kind];
    return near.street(x, z) > streets && near.wall(x, z) > walls;
  };
  const place = (items: Float32Array, kind: keyof typeof ROOM): Float32Array => {
    const out: number[] = [];
    for (let i = 0; i < items.length; i += PLACEMENT_STRIDE) {
      const [x, y, z] = [items[i], items[i + 1], items[i + 2]];
      if (!keeps(kind, x, z)) continue;
      const lift = beyond(x, z, reach + 8 + BLEND) ? 0 : groundHeight(ground, x, z) - groundHeight(before, x, z);
      out.push(x, y + lift, z);
      for (let k = i + 3; k < i + PLACEMENT_STRIDE; k += 1) out.push(items[k]);
    }
    return Float32Array.from(out);
  };
  const settled = layers.map((layer) => ({ ...layer, placements: { ...layer.placements, items: place(layer.placements.items, layer.placements.kind) } }));
  return {
    height: levelled.height,
    meshes: {
      ...meshes,
      layers: settled,
      valley: {
        ...valley,
        ground,
        placements: settled.map((l) => l.placements),
        path: treadStreets(ground, near, reach, street),
        contacts: { ...valley.contacts, values: wiped(valley.contacts, ground, reach + 6) },
        canopy: { ...valley.canopy, values: wiped(valley.canopy, ground, reach) }
      }
    }
  };
}

export const streetWidth = STREET_HALF * 2;
