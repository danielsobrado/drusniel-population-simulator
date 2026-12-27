/** A town builds homes for the households that have none, a little every month, as its treasury allows. */
import { maxBy } from '../numeric/collections';
import { round, sumOf } from '../numeric/python';
import type { Rules } from '../world/types';
import { assembleSociety } from './society';
import type { HousingStock, Incident, SettlementState } from './types';

/** Whole buildings, each of the kind that the town has fewest of for its size, until there are homes enough. */
function build(stock: readonly HousingStock[], homes: number, mix: Readonly<Record<string, number>>, holds: (type: string) => number): HousingStock[] {
  const next = stock.map((h) => ({ ...h }));
  let left = homes;
  while (left > 0) {
    const total = sumOf(next, (h) => h.capacity);
    const fitting = next.filter((h) => holds(h.type) <= left);
    const chosen = maxBy(fitting, (h) => [(mix[h.type] ?? 0) * total - h.capacity, h.type]);
    if (!chosen) break;
    chosen.buildings += 1;
    chosen.capacity += holds(chosen.type);
    chosen.vacant += holds(chosen.type);
    left -= holds(chosen.type);
  }
  return next;
}

export function buildHomes(town: SettlementState, rules: Rules): { town: SettlementState; incidents: Incident[] } {
  const config = rules.simulation.realism?.building;
  const { housing } = town.society;
  const households = sumOf(town.society.households, (g) => g.households);
  const present = sumOf(housing, (h) => h.capacity);
  const missing = config ? Math.ceil(households * (1 + config.spare)) - present : 0;
  if (missing <= 0) return { town, incidents: [] };
  const wanted = Math.min(missing, Math.ceil(present * config.perMonth));
  const paid = Math.max(0, Math.floor(town.economy.treasury / config.cost));
  // Families build for themselves too, only slower.
  const homes = Math.min(wanted, Math.max(paid, Math.ceil(wanted * config.poorPace)));
  const { types, mixByClass } = rules.society.housing;
  const built = build(housing, homes, mixByClass[town.economy.settlementClass], (type) => types[type].households);
  const added = sumOf(built, (h) => h.capacity) - present;
  if (added === 0) return { town, incidents: [] };
  const spent = Math.min(added, paid) * config.cost;
  return {
    town: {
      ...town,
      economy: { ...town.economy, treasury: round(town.economy.treasury - spent, 2) },
      society: assembleSociety({ ...town.society, housing: built }, town.cohorts, rules.society, rules.simulation.calendar.daysPerMonth)
    },
    incidents: added < config.tellFrom ? [] : [{
      kind: 'homes-built',
      message: `${added} new ${added === 1 ? 'home was' : 'homes were'} built in ${town.name}`,
      settlementId: town.settlementId,
      facts: { homes: added, cost: spent }
    }]
  };
}
