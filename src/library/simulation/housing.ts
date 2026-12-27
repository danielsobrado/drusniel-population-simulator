import { sortBy, sorted } from '../numeric/collections';
import { sum, sumOf } from '../numeric/python';
import type { Settings } from '../world/types';
import type { HousingStock } from './types';

/** The buildings a town starts with. */
export function buildHousing(households: number, settlementClass: string, config: Settings): HousingStock[] {
  const mix = config.mixByClass[settlementClass];
  const wanted = Math.ceil(households * (1 + config.vacancyRate));
  return sorted(Object.keys(mix)).map((type) => {
    const holds = config.types[type].households;
    const buildings = Math.ceil((wanted * mix[type]) / holds);
    return { type, label: config.types[type].label, buildings, capacity: buildings * holds, occupied: 0, vacant: 0 };
  });
}

/** Spreads households over the kinds of building by their room. */
export function occupy(stock: readonly HousingStock[], households: number): { housing: HousingStock[]; overcrowded: number } {
  const total = sumOf(stock, (s) => s.capacity);
  const housed = Math.min(households, total);
  const exact = stock.map((s) => (total ? (housed * s.capacity) / total : 0));
  const occupied = exact.map(Math.floor);
  const order = sortBy(stock.keys(), (i) => [-(exact[i] - occupied[i]), stock[i].type]);
  for (const i of order.slice(0, housed - sum(occupied))) occupied[i] += 1;
  return {
    housing: stock.map((s, i) => ({ ...s, occupied: occupied[i], vacant: s.capacity - occupied[i] })),
    overcrowded: households - housed
  };
}
