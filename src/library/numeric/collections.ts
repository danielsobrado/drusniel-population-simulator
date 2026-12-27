/** Ordering and grouping helpers. Strings compare by code unit, never by locale, so every machine agrees. */

export type SortKey = string | number | boolean | null | readonly SortKey[];

export function compareKeys(a: SortKey, b: SortKey): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i += 1) {
      const order = compareKeys(a[i], b[i]);
      if (order !== 0) return order;
    }
    return a.length - b.length;
  }
  if (a === b) return 0;
  return (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;
}

/** New array, stable. Each key is worked out once. */
export function sortBy<T>(items: Iterable<T>, key: (item: T) => SortKey): T[] {
  return Array.from(items, (item) => ({ item, key: key(item) }))
    .sort((a, b) => compareKeys(a.key, b.key))
    .map(({ item }) => item);
}

export function sorted<T extends string | number>(items: Iterable<T>): T[] {
  return Array.from(items).sort(compareKeys as (a: T, b: T) => number);
}

/** First of the items with the smallest key. */
export function minBy<T>(items: Iterable<T>, key: (item: T) => SortKey): T | undefined {
  let best: T | undefined;
  let bestKey: SortKey = null;
  let found = false;
  for (const item of items) {
    const own = key(item);
    if (!found || compareKeys(own, bestKey) < 0) {
      best = item;
      bestKey = own;
      found = true;
    }
  }
  return best;
}

/** First of the items with the largest key. */
export function maxBy<T>(items: Iterable<T>, key: (item: T) => SortKey): T | undefined {
  let best: T | undefined;
  let bestKey: SortKey = null;
  let found = false;
  for (const item of items) {
    const own = key(item);
    if (!found || compareKeys(own, bestKey) > 0) {
      best = item;
      bestKey = own;
      found = true;
    }
  }
  return best;
}

export function groupBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const own = key(item);
    const group = groups.get(own);
    if (group) group.push(item);
    else groups.set(own, [item]);
  }
  return groups;
}

export function indexBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T> {
  const index = new Map<K, T>();
  for (const item of items) index.set(key(item), item);
  return index;
}

export function countBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, number> {
  const counts = new Map<K, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
}

export function unique<T>(items: Iterable<T>): T[] {
  return [...new Set(items)];
}

export function add<K>(totals: Map<K, number>, key: K, amount: number): void {
  totals.set(key, (totals.get(key) ?? 0) + amount);
}

export function mapValues<V, W>(record: Record<string, V>, change: (value: V, key: string) => W): Record<string, W> {
  const out: Record<string, W> = {};
  for (const key of Object.keys(record)) out[key] = change(record[key], key);
  return out;
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

/** Only the first letter changes. */
export function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
