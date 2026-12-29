import type { SimulatorConfig, TownRecord } from '@drusniel/population-simulator';
import config from '../config/dressing.generated.json';

export interface Realm {
  readonly houses: readonly string[];
  readonly culture: string;
  readonly valleys: readonly string[];
  readonly stones: readonly string[];
  readonly street: string;
}

export interface BuildingLook {
  readonly uses: readonly string[];
  readonly words?: readonly string[];
  readonly variety: number;
}

export interface Quality {
  readonly buildings: number;
  readonly named: number;
  readonly others: number;
  readonly detail: number;
  readonly pixels: number;
  readonly shadows: number;
  readonly near: boolean;
  readonly trees: number;
}

export type QualityId = 'low' | 'medium' | 'high';
export type HourId = 'morning' | 'noon' | 'golden';

export interface Dressing {
  readonly realms: Readonly<Record<string, Realm>>;
  readonly buildings: Readonly<Record<string, BuildingLook>>;
  readonly plaza: { readonly props: readonly string[] };
  readonly lanterns: { readonly props: readonly string[]; readonly every: number };
  readonly overrides: Readonly<Record<'houses' | 'valleys' | 'stones' | 'people', Readonly<Record<string, Record<string, unknown>>>>>;
  readonly materialMode: import('@drusniel/procedural-npc/three').MaterialMode;
  readonly realismRaces: readonly string[];
  readonly dialogueEnabled: boolean;
  readonly anatomy: readonly string[];
  readonly bodies: Readonly<Record<string, string>>;
  readonly tools: Readonly<Record<string, import('@drusniel/procedural-npc').NpcWear['right']>>;
  readonly clips: Readonly<Record<string, readonly string[]>>;
  readonly quality: Readonly<Record<QualityId, Quality>>;
  readonly cavernExposure: number;
  readonly hours: Readonly<Record<HourId, { readonly label: string; readonly preset: string; readonly elevation: number; readonly dusk: number }>>;
}

export const DRESSING = config as unknown as Dressing;

/** The realm of `dressing.yaml` that a town is dressed as. */
export function realmOf(town: Pick<TownRecord, 'stateName'>, { rules }: SimulatorConfig): string {
  const region = rules.peoples.regions?.states?.[town.stateName.toLowerCase()]?.[0];
  return region in DRESSING.realms ? region : 'other';
}

type Plain = Record<string, unknown>;
const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `base` with the numbers of `changes` in their places, however deep. */
export function merge<T>(base: T, changes: Plain | undefined): T {
  if (!changes) return base;
  const out: Plain = { ...(base as Plain) };
  for (const [key, value] of Object.entries(changes)) out[key] = isPlain(value) && isPlain(out[key]) ? merge(out[key], value) : value;
  return out as T;
}

/** A recipe with the overrides for every realm, then those for its own. */
export const overridden = <T>(kind: keyof Dressing['overrides'], realm: string, recipe: T): T =>
  merge(merge(recipe, DRESSING.overrides[kind].all), DRESSING.overrides[kind][realm]);
