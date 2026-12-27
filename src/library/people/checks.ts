/** What must hold among the named people after every change. */
import { countBy, indexBy } from '../numeric/collections';
import type { Cast, SettlementState, Trade } from '../simulation/types';
import type { Settings } from '../world/types';

/** `minimum`: also that no town has too few, which is only made good at the end of a month. */
export function checkCast(cast: Cast, towns: readonly SettlementState[], trade: Trade, config: Settings, minimum: boolean): string[] {
  const broken: string[] = [];
  const alive = cast.people.filter((p) => p.alive);
  const counts = countBy(alive, (p) => p.settlementId);
  for (const s of towns) {
    const budget = cast.budget[s.settlementId] ?? 0;
    const here = counts.get(s.settlementId) ?? 0;
    if ((minimum && here < budget) || here > Math.floor(budget * (1 + config.maxOverBudget))) broken.push(`${s.name} has ${here} named people, budget ${budget}`);
  }
  const households = new Set<string>(cast.households.map((h) => h.id));
  if (cast.people.some((p) => !households.has(p.householdId))) broken.push('a person belongs to no household');
  const stock = new Map<string, number>(towns.flatMap((s) => s.society.housing.map((h) => [`${s.settlementId}|${h.type}`, h.buildings] as const)));
  const built = countBy(cast.dwellings, (d): string => `${d.settlementId}|${d.type}`);
  if ([...built].some(([key, n]) => n > (stock.get(key) ?? -1))) broken.push('more named dwellings than the housing stock has buildings');
  if (cast.dwellings.some((d) => d.households.length > d.capacity)) broken.push('a dwelling holds more households than it has room for');
  const homes = new Set(cast.dwellings.map((d) => d.id));
  if (cast.households.some((h) => h.homeId && !homes.has(h.homeId))) broken.push('a household lives in a dwelling that does not exist');
  const filled = new Map(towns.flatMap((s) => s.society.businesses.map((b) => [b.id, b.filled] as const)));
  const named = countBy(alive.filter((p) => p.role === 'worker'), (p) => p.businessId ?? '');
  if ([...named].some(([id, n]) => n > (filled.get(id) ?? -1))) broken.push('more named workers than filled posts, or a worker at a business that does not exist');
  const active = new Set(trade.traders.filter((t) => t.active).map((t) => t.id));
  const holders = countBy(alive.filter((p) => p.role === 'trader'), (p) => p.traderId ?? '');
  if ([...holders].some(([id, n]) => n > 1 || !active.has(id))) broken.push('a caravan post held twice, or by someone whose post is gone');
  if (alive.some((p) => (p.role === 'trader') !== Boolean(p.traderId) || (p.role === 'outlaw') !== Boolean(p.routeId))) broken.push('a role without its link');
  return [...broken, ...checkTies(cast, config.daysPerYear)];
}

export function checkTies(cast: Cast, year: number): string[] {
  const people = indexBy(cast.people, (p) => p.id);
  const broken: string[] = [];
  const spouses = new Map<string, number>();
  for (const tie of cast.relationships) {
    const ends = tie.kind === 'employer' ? [tie.b] : [tie.a, tie.b];
    const [first, second = first] = ends.map((x) => people.get(x));
    if (!first || !second) {
      broken.push(`${tie.id} links someone who is not in the cast`);
      continue;
    }
    if (tie.kind === 'spouse' && tie.until === null) {
      if (!first.alive || !second.alive) broken.push(`${tie.id} is a marriage that outlived a spouse`);
      for (const x of ends) spouses.set(x, (spouses.get(x) ?? 0) + 1);
    }
    if (tie.kind === 'parent' && second.birthDay - first.birthDay < 14 * year) broken.push(`${tie.id}: a parent too young for their child`);
    if (tie.kind !== 'parent' && tie.kind !== 'sibling' && [first, second].some((p) => p.deathDay !== null && tie.since > p.deathDay)) {
      broken.push(`${tie.id} began after someone in it had died`);
    }
  }
  if ([...spouses.values()].some((n) => n > 1)) broken.push('someone has two living spouses');
  return broken;
}
