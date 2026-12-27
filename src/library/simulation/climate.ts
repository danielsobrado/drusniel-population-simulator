import { round } from '../numeric/python';
import { Random } from '../numeric/random';
import type { Settings } from '../world/types';
import type { ClimateState } from './types';

export const NEUTRAL_CLIMATE: ClimateState = { month: 1, profile: 'neutral', season: 'neutral', rainfall: 1, yieldFactor: 1, hazard: null };

/** The weather of one month, by the land round a town. */
export function climateFor(
  biome: string | null,
  { monthIndex, monthsPerYear, seed, settlementId, config }: { monthIndex: number; monthsPerYear: number; seed: number; settlementId: string; config: Settings }
): ClimateState {
  const month = (monthIndex % monthsPerYear) + 1;
  if (!config.enabled) return { ...NEUTRAL_CLIMATE, month };
  const index = Math.floor(((month - 1) * 12) / monthsPerYear);
  const name = (biome ?? '').toLowerCase();
  const keyword = Object.keys(config.biomeProfiles).find((k) => name.includes(k));
  const profile: string = keyword === undefined ? config.defaultProfile : config.biomeProfiles[keyword];
  const random = new Random(`${seed}:${monthIndex}:${settlementId}:climate`);
  const rainfall = Math.max(0, 1 + random.uniform(-config.rainfallVariability, config.rainfallVariability));
  const factor = config.profiles[profile][index] * (1 + config.rainfallSensitivity * (rainfall - 1));
  return {
    month,
    profile,
    season: config.seasons[index],
    rainfall: round(rainfall, 4),
    yieldFactor: round(Math.max(config.minimumYield, Math.min(config.maximumYield, factor)), 4),
    hazard: rainfall < config.droughtThreshold ? 'drought' : rainfall > config.floodThreshold ? 'flood' : null
  };
}
