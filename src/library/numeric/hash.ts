/** SHA-2, synchronous: seeds and digests are needed in the middle of a step, where `crypto.subtle` cannot be awaited. */

const PRIMES: bigint[] = [];
for (let n = 2n; PRIMES.length < 80; n += 1n) {
  if (PRIMES.every((p) => n % p !== 0n)) PRIMES.push(n);
}

function rootBits(value: bigint, degree: 2n | 3n): bigint {
  // The first 64 bits of the fractional part of the root of a small prime.
  const target = value << (64n * degree);
  let low = 0n;
  let high = 1n << 72n;
  while (low < high) {
    const middle = (low + high + 1n) >> 1n;
    if (middle ** degree <= target) low = middle;
    else high = middle - 1n;
  }
  return low & 0xffffffffffffffffn;
}

const high = (value: bigint): number => Number(value >> 32n) | 0;
const low = (value: bigint): number => Number(value & 0xffffffffn) | 0;

const CUBE = PRIMES.map((p) => rootBits(p, 3n));
const START = PRIMES.slice(0, 8).map((p) => rootBits(p, 2n));
const K_HIGH = Int32Array.from(CUBE, high);
const K_LOW = Int32Array.from(CUBE, low);

function padded(bytes: Uint8Array, block: number, lengthBytes: number): DataView {
  const size = Math.ceil((bytes.length + 1 + lengthBytes) / block) * block;
  const data = new Uint8Array(size);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(size - 4, (bytes.length * 8) >>> 0);
  view.setUint32(size - 8, Math.floor(bytes.length / 0x20000000));
  return view;
}

const wHigh = new Int32Array(80);
const wLow = new Int32Array(80);

/** The eight 64-bit words of the digest as sixteen 32-bit words, most significant first. */
export function sha512Words(bytes: Uint8Array): Uint32Array {
  const view = padded(bytes, 128, 16);
  const sh = Int32Array.from(START, high);
  const sl = Int32Array.from(START, low);
  for (let offset = 0; offset < view.byteLength; offset += 128) {
    for (let i = 0; i < 16; i += 1) {
      wHigh[i] = view.getInt32(offset + i * 8);
      wLow[i] = view.getInt32(offset + i * 8 + 4);
    }
    for (let i = 16; i < 80; i += 1) {
      const ah = wHigh[i - 15];
      const al = wLow[i - 15];
      const bh = wHigh[i - 2];
      const bl = wLow[i - 2];
      const s0h = ((ah >>> 1) | (al << 31)) ^ ((ah >>> 8) | (al << 24)) ^ (ah >>> 7);
      const s0l = ((al >>> 1) | (ah << 31)) ^ ((al >>> 8) | (ah << 24)) ^ ((al >>> 7) | (ah << 25));
      const s1h = ((bh >>> 19) | (bl << 13)) ^ ((bl >>> 29) | (bh << 3)) ^ (bh >>> 6);
      const s1l = ((bl >>> 19) | (bh << 13)) ^ ((bh >>> 29) | (bl << 3)) ^ ((bl >>> 6) | (bh << 26));
      const sumLow = (wLow[i - 16] >>> 0) + (s0l >>> 0) + (wLow[i - 7] >>> 0) + (s1l >>> 0);
      wLow[i] = sumLow | 0;
      wHigh[i] = (wHigh[i - 16] + s0h + wHigh[i - 7] + s1h + Math.floor(sumLow / 4294967296)) | 0;
    }
    let ah = sh[0], bh = sh[1], ch = sh[2], dh = sh[3], eh = sh[4], fh = sh[5], gh = sh[6], hh = sh[7];
    let al = sl[0], bl = sl[1], cl = sl[2], dl = sl[3], el = sl[4], fl = sl[5], gl = sl[6], hl = sl[7];
    for (let i = 0; i < 80; i += 1) {
      const s1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const s1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const chh = (eh & fh) ^ (~eh & gh);
      const chl = (el & fl) ^ (~el & gl);
      const t1l = (hl >>> 0) + (s1l >>> 0) + (chl >>> 0) + (K_LOW[i] >>> 0) + (wLow[i] >>> 0);
      const t1h = (hh + s1h + chh + K_HIGH[i] + wHigh[i] + Math.floor(t1l / 4294967296)) | 0;
      const s0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const s0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const t2l = (s0l >>> 0) + (((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0);
      const t2h = (s0h + ((ah & bh) ^ (ah & ch) ^ (bh & ch)) + Math.floor(t2l / 4294967296)) | 0;
      hh = gh; hl = gl; gh = fh; gl = fl; fh = eh; fl = el;
      const e = (dl >>> 0) + (t1l % 4294967296);
      eh = (dh + t1h + Math.floor(e / 4294967296)) | 0;
      el = e | 0;
      dh = ch; dl = cl; ch = bh; cl = bl; bh = ah; bl = al;
      const a = (t1l % 4294967296) + (t2l % 4294967296);
      ah = (t1h + t2h + Math.floor(a / 4294967296)) | 0;
      al = a | 0;
    }
    const nh = [ah, bh, ch, dh, eh, fh, gh, hh];
    const nl = [al, bl, cl, dl, el, fl, gl, hl];
    for (let i = 0; i < 8; i += 1) {
      const total = (sl[i] >>> 0) + (nl[i] >>> 0);
      sl[i] = total | 0;
      sh[i] = (sh[i] + nh[i] + Math.floor(total / 4294967296)) | 0;
    }
  }
  const out = new Uint32Array(16);
  for (let i = 0; i < 8; i += 1) {
    out[i * 2] = sh[i];
    out[i * 2 + 1] = sl[i];
  }
  return out;
}

const encoder = new TextEncoder();
const rotate = (x: number, by: number): number => (x >>> by) | (x << (32 - by));

export function sha256Hex(text: string | Uint8Array): string {
  const view = padded(typeof text === 'string' ? encoder.encode(text) : text, 64, 8);
  const state = Int32Array.from(START, high);
  const w = new Int32Array(64);
  for (let offset = 0; offset < view.byteLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getInt32(offset + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const a = w[i - 15];
      const b = w[i - 2];
      w[i] = (w[i - 16] + (rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3)) + w[i - 7] + (rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K_HIGH[i] + w[i]) | 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => { state[i] = (state[i] + value) | 0; });
  }
  return Array.from(state, (word) => (word >>> 0).toString(16).padStart(8, '0')).join('');
}
