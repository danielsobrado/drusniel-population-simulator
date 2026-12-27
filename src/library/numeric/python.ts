/**
 * Arithmetic with fixed, documented rounding. The engine's results depend on the last bit of every sum, so
 * these follow the rules of the Python engine that the simulation was first written in, and was checked against.
 */

/** Rounds to `digits` decimals, exact halves to the even neighbour. */
export function round(value: number, digits = 0): number {
  const scale = 10 ** digits;
  const scaled = value * scale;
  if (!Number.isFinite(scaled)) return value;
  const below = Math.floor(scaled);
  const rest = scaled - below;
  if (Math.abs(rest - 0.5) > 1e-6) return (rest > 0.5 ? below + 1 : below) / scale;
  // Close to a half: the product above may have lost what decides, so ask the exact decimal expansion.
  const exact = Math.abs(value).toFixed(Math.min(100, digits + 40));
  const point = exact.indexOf('.');
  const tail = exact.slice(point + 1 + digits);
  if (/^50*$/.test(tail)) return (below % 2 === 0 ? below : below + 1) / scale;
  return Number(value.toFixed(digits));
}

/** Rounds halves up. */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

/** Compensated (Neumaier) sum, so that order and length hardly matter. */
export function sum(values: Iterable<number>): number {
  let total = 0;
  let lost = 0;
  for (const value of values) {
    const next = total + value;
    lost += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  return lost !== 0 && Number.isFinite(lost) ? total + lost : total;
}

export function sumOf<T>(items: Iterable<T>, value: (item: T) => number): number {
  let total = 0;
  let lost = 0;
  for (const item of items) {
    const amount = value(item);
    const next = total + amount;
    lost += Math.abs(total) >= Math.abs(amount) ? total - next + amount : amount - next + total;
    total = next;
  }
  return lost !== 0 && Number.isFinite(lost) ? total + lost : total;
}

export function count<T>(items: Iterable<T>, test: (item: T) => unknown): number {
  let total = 0;
  for (const item of items) if (test(item)) total += 1;
  return total;
}

const SPLIT = 134217729;

/** Square as an unevaluated sum of two numbers. */
function square(x: number): [number, number] {
  const product = x * x;
  const wide = SPLIT * x;
  const high = wide - (wide - x);
  const low = x - high;
  return [product, high * high - product + 2 * high * low + low * low];
}

/** Length of (x, y), right to the last bit. */
export function hypot(x: number, y: number): number {
  const [a, aLow] = square(Math.max(Math.abs(x), Math.abs(y)));
  const [b, bLow] = square(Math.min(Math.abs(x), Math.abs(y)));
  const total = a + b;
  if (total === 0) return 0;
  const root = Math.sqrt(total);
  const [r, rLow] = square(root);
  const rest = total - r + (a - total + b) + (aLow + bLow - rLow);
  return root + rest / (2 * root);
}

export function distance(a: readonly number[], b: readonly number[]): number {
  return hypot(a[0] - b[0], a[1] - b[1]);
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function isClose(a: number, b: number, relative = 1e-9, absolute = 0): boolean {
  return a === b || Math.abs(a - b) <= Math.max(relative * Math.max(Math.abs(a), Math.abs(b)), absolute);
}

/** Whole number with thousands separators. */
export function grouped(value: number): string {
  return String(round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Fixed number of decimals with thousands separators. */
export function fixed(value: number, digits = 0): string {
  const [whole, part] = round(value, digits).toFixed(digits).split('.');
  const text = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return part === undefined ? text : `${text}.${part}`;
}
