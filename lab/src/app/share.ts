/** A simulation as a link: what it began with and what was done to it. The same link always plays out the same. */
import type { Intervention } from '@drusniel/population-simulator';
import type { SceneScope } from './config';

export interface Recipe {
  readonly label: string;
  readonly scope: SceneScope;
  readonly seed: number;
  readonly days: number;
  readonly changes: Readonly<Record<string, unknown>>;
  /** What was brought about, and on which day. */
  readonly deeds: readonly { readonly day: number; readonly spec: Intervention }[];
  readonly town?: string;
}

const MOST_DAYS = 360 * 100;

export const toHash = (recipe: Recipe): string => `#play=${encodeURIComponent(JSON.stringify(recipe))}`;

/** Null for anything that is not such a link. */
export function fromHash(hash: string): Recipe | null {
  if (!hash.startsWith('#play=')) return null;
  try {
    const { label, scope, seed, days, changes, deeds, town } = JSON.parse(decodeURIComponent(hash.slice(6))) as Partial<Recipe>;
    if (typeof scope?.type !== 'string' || !Number.isInteger(seed) || typeof days !== 'number' || !(days >= 0 && days <= MOST_DAYS)) return null;
    return {
      label: String(label ?? 'A shared simulation').slice(0, 80), scope, seed: seed!, days: Math.round(days),
      changes: typeof changes === 'object' && changes ? changes : {},
      deeds: Array.isArray(deeds) ? deeds.filter((d) => Number.isInteger(d?.day) && typeof d.spec?.kind === 'string').slice(0, 200) : [],
      ...(typeof town === 'string' && { town })
    };
  } catch {
    return null;
  }
}
