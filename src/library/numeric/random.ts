import { sha512Words } from './hash';

const N = 624;
const M = 397;
const encoder = new TextEncoder();
/** The state every seeding starts from; the same each time, so worked out once. */
const BASE = (() => {
  const mt = new Uint32Array(N);
  mt[0] = 19650218;
  for (let i = 1; i < N; i += 1) {
    const last = mt[i - 1] ^ (mt[i - 1] >>> 30);
    mt[i] = Math.imul(1812433253, last) + i;
  }
  return mt;
})();

/**
 * Mersenne Twister seeded by text. Every decision has a stream of its own, such as `seed:day:person`, so a new
 * decision never shifts the ones that were there before.
 */
export class Random {
  private readonly mt = new Uint32Array(BASE);
  private index = N;

  public constructor(seed: string) {
    this.seed(keyOf(encoder.encode(seed)));
  }

  private seed(key: Uint32Array): void {
    const { mt } = this;
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k > 0; k -= 1) {
      const last = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (mt[i] ^ Math.imul(last, 1664525)) + key[j] + j;
      i += 1;
      j += 1;
      if (i >= N) { mt[0] = mt[N - 1]; i = 1; }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k -= 1) {
      const last = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (mt[i] ^ Math.imul(last, 1566083941)) - i;
      i += 1;
      if (i >= N) { mt[0] = mt[N - 1]; i = 1; }
    }
    mt[0] = 0x80000000;
  }

  private refill(): void {
    const { mt } = this;
    for (let k = 0; k < N; k += 1) {
      const y = (mt[k] & 0x80000000) | (mt[(k + 1) % N] & 0x7fffffff);
      mt[k] = mt[(k + M) % N] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
    }
    this.index = 0;
  }

  private word(): number {
    if (this.index >= N) this.refill();
    let y = this.mt[this.index];
    this.index += 1;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** From 0 up to, but not including, 1. */
  public random(): number {
    const a = this.word() >>> 5;
    const b = this.word() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  public uniform(low: number, high: number): number {
    return low + (high - low) * this.random();
  }

  private below(limit: number): number {
    const bits = 32 - Math.clz32(limit);
    let value = this.word() >>> (32 - bits);
    while (value >= limit) value = this.word() >>> (32 - bits);
    return value;
  }

  /** Whole number, both ends included. */
  public int(low: number, high: number): number {
    return low + this.below(high - low + 1);
  }

  public choice<T>(items: readonly T[] | string): T {
    return items[this.below(items.length)] as T;
  }

  /** One item, its chance in proportion to its weight. */
  public weighted<T>(items: readonly T[], weights: readonly number[]): T {
    const reach: number[] = [];
    let total = 0;
    for (const weight of weights) {
      total += weight;
      reach.push(total);
    }
    if (!(total > 0)) throw new RangeError('Weights must add up to more than zero.');
    const wanted = this.random() * total;
    let low = 0;
    let high = items.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (wanted < reach[middle]) high = middle;
      else low = middle + 1;
    }
    return items[low];
  }
}

/** The text and its hash as one large number, in 32-bit words from the least significant. */
function keyOf(text: Uint8Array): Uint32Array {
  const hash = sha512Words(text);
  const bytes = text.length + 64;
  const key = new Uint32Array(Math.ceil(bytes / 4));
  for (let i = 0; i < 16; i += 1) key[i] = hash[15 - i];
  for (let i = 0; i < text.length; i += 1) {
    const place = i + 64;
    key[place >> 2] |= text[text.length - 1 - i] << ((place & 3) * 8);
  }
  let used = key.length;
  while (used > 1 && key[used - 1] === 0) used -= 1;
  return key.subarray(0, used);
}
