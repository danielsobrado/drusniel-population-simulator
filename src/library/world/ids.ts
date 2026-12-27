/** Stable ids shared with the game; keep the prefixes as they are. */
export const settlementId = (sourceId: number): string => `settlement:azgaar-burg:${sourceId}`;
export const stateId = (sourceId: number): string => `region:azgaar-state:${sourceId}`;
export const provinceId = (sourceId: number): string => `region:azgaar-province:${sourceId}`;
export const cultureId = (sourceId: number): string => `culture:azgaar:${sourceId}`;
const CULTURE = 'culture:azgaar:';
export const cultureSource = (id: string | null | undefined): string =>
  id?.startsWith(CULTURE) ? id.slice(CULTURE.length) : (id ?? '');
