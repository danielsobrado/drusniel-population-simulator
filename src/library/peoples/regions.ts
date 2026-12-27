/** The mix of races of a town, by its region and its people. */
import type { Settings } from '../world/types';

/** The region that has towns of this people in this state, or the state's first region. */
export function regionOf(peoples: Settings, stateName: string | null | undefined, people: string | null | undefined): string | null {
  const table = peoples.regions ?? {};
  const claimed: string[] = table.states?.[(stateName ?? '').toLowerCase()] ?? [];
  return claimed.find((region) => people != null && people in table.towns[region]) ?? claimed[0] ?? null;
}

/** The region of a town that has a city or a hold in the rock, or null for any other town. */
export function delvedRegion(peoples: Settings, stateName: string | null, people: string | null | undefined): string | null {
  const region = regionOf(peoples, stateName, people);
  if (!region) return null;
  const { settings, delved } = peoples.regions;
  return settings[region] === 'underground' || (delved[region] ?? []).includes(people) ? region : null;
}

export function regionWeights(peoples: Settings, stateName: string | null, people: string | null): Record<string, number> | null {
  const region = regionOf(peoples, stateName, people);
  return region ? (peoples.regions.towns[region][people ?? ''] ?? null) : null;
}
