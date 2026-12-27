/** Streets that spread from a plaza like branches, and the way along them from one door to another. */
import { dice } from './random';

export interface Point {
  readonly x: number;
  readonly z: number;
}

export interface Street {
  readonly points: readonly Point[];
  /** Metres from its beginning to each point. */
  readonly along: readonly number[];
  /** The street it leaves, and where; none for those that begin at the plaza. */
  readonly parent: number | null;
  readonly at: number;
}

/** A place beside a street. */
export interface Spot extends Point {
  readonly street: number;
  readonly at: number;
}

export const STREET_HALF = 2.1;
export const PLAZA = 11;
const STEP = 4;

const lengthOf = (street: Street): number => street.along.at(-1) ?? 0;

export function pointAt(street: Street, at: number): Point & { readonly dx: number; readonly dz: number } {
  const { points, along } = street;
  let i = 1;
  while (i < points.length - 1 && along[i] < at) i += 1;
  const [a, b] = [points[i - 1], points[i]];
  const run = along[i] - along[i - 1];
  const share = Math.min(1, Math.max(0, (at - along[i - 1]) / run));
  return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share, dx: (b.x - a.x) / run, dz: (b.z - a.z) / run };
}

function lay(from: Point, heading: number, length: number, bend: number, parent: number | null, at: number): Street {
  const points: Point[] = [from];
  const along = [0];
  let [x, z, turn] = [from.x, from.z, heading];
  for (let gone = STEP; gone <= length; gone += STEP) {
    turn += bend * STEP;
    x += Math.sin(turn) * STEP;
    z += Math.cos(turn) * STEP;
    points.push({ x, z });
    along.push(gone);
  }
  return { points, along, parent, at };
}

/** `reach`: metres from the middle to the last house. */
export function layStreets(seed: string, reach: number): Street[] {
  const roll = dice(`${seed}:streets`);
  const count = reach > 62 ? 6 : 5;
  const first = roll() * Math.PI * 2;
  const streets: Street[] = [];
  for (let i = 0; i < count; i += 1) {
    const heading = first + ((i + (roll() - 0.5) * 0.3) / count) * Math.PI * 2;
    const start = { x: Math.sin(heading) * PLAZA * 0.8, z: Math.cos(heading) * PLAZA * 0.8 };
    streets.push(lay(start, heading, reach - PLAZA, (roll() - 0.5) * 0.012, null, 0));
  }
  // Every street far enough out sends off a lane, always to the same hand so that lanes do not meet.
  const hand = roll() < 0.5 ? -1 : 1;
  if (reach > 48) {
    for (let i = 0; i < count; i += 1) {
      const at = Math.round((reach * 0.42) / STEP) * STEP;
      const from = pointAt(streets[i], at);
      const heading = Math.atan2(from.dx, from.dz) + hand * (0.95 + roll() * 0.15);
      streets.push(lay(from, heading, reach * 0.42, -hand * 0.012, i, at));
    }
  }
  return streets;
}

/** Metres from a place to the nearest street or the plaza; below 0 on them. */
export function toStreet(streets: readonly Pick<Street, 'points'>[], x: number, z: number): number {
  // Squares are compared and one root taken: hundreds of thousands of places ask, and `Math.hypot` is slow.
  let nearest = Infinity;
  for (const { points } of streets) {
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const share = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const [offX, offZ] = [x - a.x - dx * share, z - a.z - dz * share];
      nearest = Math.min(nearest, offX * offX + offZ * offZ);
    }
  }
  return Math.min(Math.sqrt(x * x + z * z) - PLAZA, Math.sqrt(nearest) - STREET_HALF);
}

/** From a place on a street to where that street leaves another, and so on to the plaza. */
function climb(streets: readonly Street[], from: { readonly street: number; readonly at: number }): { street: number; at: number }[] {
  const steps = [{ street: from.street, at: from.at }];
  for (let { parent, at } = streets[from.street]; parent !== null; { parent, at } = streets[parent]) steps.push({ street: parent, at });
  return steps;
}

function stretch(street: Street, from: number, to: number): Point[] {
  const out: Point[] = [pointAt(street, from)];
  const inner = street.points.filter((_, i) => street.along[i] > Math.min(from, to) && street.along[i] < Math.max(from, to));
  out.push(...(from < to ? inner : inner.reverse()), pointAt(street, to));
  return out;
}

/** Round the well: along the rim of the plaza by the shorter way. */
function acrossPlaza(from: Point, to: Point): Point[] {
  const radius = PLAZA * 0.62;
  const [a, b] = [Math.atan2(from.x, from.z), Math.atan2(to.x, to.z)];
  const turn = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const steps = Math.max(1, Math.ceil(Math.abs(turn) / 0.5));
  return Array.from({ length: steps + 1 }, (_, i) => ({ x: Math.sin(a + (turn * i) / steps) * radius, z: Math.cos(a + (turn * i) / steps) * radius }));
}

/** The way from door to door along the streets. */
export function wayBetween(streets: readonly Street[], a: Spot, b: Spot): Point[] {
  const [up, down] = [climb(streets, a), climb(streets, b)];
  const out: Point[] = [a];
  const shared = up.findIndex((u) => down.some((d) => d.street === u.street));
  const meet = shared < 0 ? -1 : down.findIndex((d) => d.street === up[shared].street);
  for (const [i, step] of up.entries()) {
    if (i === shared) {
      out.push(...stretch(streets[step.street], step.at, down[meet].at));
      break;
    }
    out.push(...stretch(streets[step.street], step.at, 0));
  }
  const rest = shared < 0 ? down : down.slice(0, meet);
  if (shared < 0) {
    const [last, first] = [streets[up.at(-1)!.street].points[0], streets[down.at(-1)!.street].points[0]];
    out.push(...acrossPlaza(last, first));
  }
  for (const step of [...rest].reverse()) out.push(...stretch(streets[step.street], 0, step.at));
  out.push(b);
  return out;
}

export { lengthOf as streetLength };
