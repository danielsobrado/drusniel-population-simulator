import { sha256Hex } from './hash';

/** JSON with sorted keys: equal values give equal text, whatever order they were built in. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError('non_finite_number');
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  const rows = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${rows.join(',')}}`;
}

/** FNV-1a over the canonical text: short, for telling rule sets apart. */
export function checksum(value: unknown): string {
  const text = canonicalJson(value);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  return hash.toString(16).padStart(8, '0');
}

/** First 16 hex digits of the SHA-256 of the canonical text. */
export function digest(value: unknown): string {
  return sha256Hex(canonicalJson(value)).slice(0, 16);
}
