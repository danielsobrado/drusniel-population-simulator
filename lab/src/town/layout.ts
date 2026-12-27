/** Puts houses along the streets, front to the street, none on another. */
import { dice } from './random';
import { layStreets, PLAZA, pointAt, STREET_HALF, streetLength, type Point, type Spot, type Street } from './streets';

/** What a design covers, front to +z, in metres round its origin. */
export interface Extent {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface Lot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly extent: Extent;
  /** Where one stands before its door. */
  readonly door: Spot;
}

export interface Placing {
  readonly id: string;
  readonly extent: Extent;
}

export interface TownLayout {
  readonly streets: readonly Street[];
  readonly lots: readonly Lot[];
  /** Metres from the middle to the outermost wall. */
  readonly reach: number;
}

const GAP = 1.4;
const SMALLEST = 40;
const LARGEST = 150;

/** A place in a lot's own frame, in the town. */
export function placeIn({ x, z, yaw }: Pick<Lot, 'x' | 'z' | 'yaw'>, lx: number, lz: number): Point {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return { x: x + lx * cos + lz * sin, z: z - lx * sin + lz * cos };
}

/** Metres from a place to the walls of a lot, 0 within. */
export function toLot({ x, z, yaw, extent }: Lot, px: number, pz: number): number {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const [dx, dz] = [px - x, pz - z];
  const [lx, lz] = [dx * cos - dz * sin, dx * sin + dz * cos];
  const [offX, offZ] = [Math.max(extent.minX - lx, 0, lx - extent.maxX), Math.max(extent.minZ - lz, 0, lz - extent.maxZ)];
  return Math.sqrt(offX * offX + offZ * offZ);
}

const corners = (lot: Lot): Point[] => {
  const { minX, maxX, minZ, maxZ } = lot.extent;
  return [placeIn(lot, minX, minZ), placeIn(lot, maxX, minZ), placeIn(lot, maxX, maxZ), placeIn(lot, minX, maxZ)];
};

/** Metres from the origin of a design to its farthest corner. */
const spread = ({ minX, maxX, minZ, maxZ }: Extent): number => Math.hypot(Math.max(-minX, maxX), Math.max(-minZ, maxZ));

/** Whether two lots come closer than `GAP`, by the axes of both. */
export function collide(a: Lot, b: Lot, gap = GAP): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > spread(a.extent) + spread(b.extent) + gap) return false;
  const [ca, cb] = [corners(a), corners(b)];
  for (const { yaw } of [a, b]) {
    for (const [ax, az] of [[Math.cos(yaw), -Math.sin(yaw)], [Math.sin(yaw), Math.cos(yaw)]]) {
      const span = (points: Point[]): [number, number] => {
        const along = points.map((p) => p.x * ax + p.z * az);
        return [Math.min(...along), Math.max(...along)];
      };
      const [[a0, a1], [b0, b1]] = [span(ca), span(cb)];
      if (a1 + gap <= b0 || b1 + gap <= a0) return false;
    }
  }
  return true;
}

/** Pieces of street as thin lots, so that one test serves for both. */
function pave(streets: readonly Street[]): Lot[] {
  return streets.flatMap(({ points }, street) => points.slice(1).map((b, i): Lot => {
    const a = points[i];
    const half = Math.hypot(b.x - a.x, b.z - a.z) / 2;
    const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
    return { id: '', x, z, yaw: Math.atan2(b.x - a.x, b.z - a.z), extent: { minX: -STREET_HALF, maxX: STREET_HALF, minZ: -half, maxZ: half }, door: { street, at: 0, x, z } };
  }));
}

/** The first free place for a building, counted from the plaza. */
export function findLot(streets: readonly Street[], lots: readonly Lot[], { id, extent }: Placing, seed: string, paving = pave(streets)): Lot | null {
  const roll = dice(`${seed}:${id}`);
  const slack = roll() * 1.2;
  const longest = Math.max(...streets.map((s) => streetLength(s) + s.at));
  const depth = extent.maxZ;
  for (let far = 2; far < longest; far += 2) {
    for (const [index, street] of streets.entries()) {
      const at = far - street.at;
      if (at < 0 || at > streetLength(street)) continue;
      const p = pointAt(street, at);
      for (const side of roll() < 0.5 ? [1, -1] : [-1, 1]) {
        const [nx, nz] = [-p.dz * side, p.dx * side];
        // The house that fronts the street here already leaves no room for another.
        if (lots.some(({ door, x, z, extent: e }) => door.street === index && Math.abs(door.at - at) < Math.min(-e.minX, e.maxX) && (x - door.x) * nx + (z - door.z) * nz > 0)) continue;
        const away = STREET_HALF + 0.6 + slack + depth;
        const yaw = Math.atan2(-nx, -nz);
        const [x, z] = [p.x + nx * away, p.z + nz * away];
        const stand = STREET_HALF * 0.75;
        const lot: Lot = { id, x, z, yaw, extent, door: { street: index, at, x: p.x + nx * stand, z: p.z + nz * stand } };
        if (toLot(lot, 0, 0) < PLAZA || lots.some((other) => collide(lot, other)) || paving.some((piece) => collide(lot, piece, 0.3))) continue;
        return lot;
      }
    }
  }
  return null;
}

/** A town just large enough for all it is asked to hold. The same for the same names and sizes. */
export function layTown(seed: string, placings: readonly Placing[]): TownLayout {
  for (let reach = SMALLEST; ; reach += 8) {
    const streets = layStreets(seed, reach);
    const paving = pave(streets);
    const lots: Lot[] = [];
    for (const placing of placings) {
      const lot = findLot(streets, lots, placing, seed, paving);
      if (lot) lots.push(lot);
      else if (reach < LARGEST) break;
    }
    if (lots.length === placings.length || reach >= LARGEST) {
      const far = Math.max(PLAZA, ...lots.flatMap((lot) => corners(lot).map((p) => Math.hypot(p.x, p.z))));
      return { streets, lots, reach: far };
    }
  }
}
