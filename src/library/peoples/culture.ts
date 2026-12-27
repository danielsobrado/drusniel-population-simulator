/** What a town's institutions ask to have built, as assets that the game already has. */
import { count, sumOf } from '../numeric/python';
import type { SettlementState } from '../simulation/types';
import type { Settings, TownRecord } from '../world/types';
import { profileKey } from './catalog';
import type { Infrastructure } from './types';

export function environmentOf(record: TownRecord): string | null {
  const { biome } = record.geography;
  return biome === 'Wetland' || biome === 'Wetlands' ? 'wetland' : biome;
}

export function infrastructureOf(town: Omit<SettlementState, 'infrastructure'>, peoples: Settings): Infrastructure[] {
  const key = profileKey(town.identity);
  const institutions: Settings[] = (key && peoples.profiles?.[key]?.institutions) || [];
  if (institutions.length === 0) return [];
  const { society, economy } = town;
  const working = (test: (b: { kind: string; sector: string }) => boolean): number =>
    count(society.businesses, (b) => b.filled > 0 && test(b));
  const demand: Record<string, number> = {
    trade: Number(economy.tradeBalance !== 0) + Number(economy.marketId !== null),
    housing: society.overcrowdedHouseholds + sumOf(society.housing, (h) => h.buildings),
    industry: working((b) => b.sector === 'crafts'),
    mining: working((b) => b.kind === 'mine'),
    woodland: working((b) => b.kind === 'woodcutter'),
    civic: working((b) => ['garrison', 'watch-post', 'temple'].includes(b.kind))
  };
  return institutions
    .filter((item) => item.environment == null || item.environment === town.environment)
    .map((item) => ({ institutionId: item.id, assetId: item.assetId, demand: demand[item.demand] }));
}
