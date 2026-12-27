/**
 * Where a business is found. A farm or mine works outside the town, a baker at home, and market stalls share a
 * hall. It follows from the list of businesses, so nothing of it is stored.
 */
import { sortBy } from '../numeric/collections';
import type { Settings } from '../world/types';
import type { SettlementState } from './types';

/** Id of the premises by business: null in the country, `home:…` for work done at home. */
export function premisesOf(town: Pick<SettlementState, 'sourceId' | 'society'>, config: Settings): Map<string, string | null> {
  const seen = new Map<string, number>();
  const out = new Map<string, string | null>();
  for (const b of sortBy(town.society.businesses, (x) => x.id)) {
    if (config.rural.includes(b.kind)) {
      out.set(b.id, null);
    } else if (config.homeBased.includes(b.kind)) {
      out.set(b.id, `home:${b.id}`);
    } else {
      const number = (seen.get(b.kind) ?? 0) + 1;
      seen.set(b.kind, number);
      out.set(b.id, `premises:${town.sourceId}:${b.kind}:${Math.ceil(number / (config.shared[b.kind]?.per ?? 1))}`);
    }
  }
  return out;
}
