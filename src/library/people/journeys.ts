/** Named households among those who move to another town. */
import { countBy, groupBy, indexBy, minBy, sortBy } from '../numeric/collections';
import { count, sumOf } from '../numeric/python';
import { Random } from '../numeric/random';
import { preferences, rankOpportunities } from '../peoples/decisions';
import { personRules } from '../peoples/physiology';
import { totalOf, type Cast, type Journey, type Person, type SettlementState } from '../simulation/types';
import type { Settings } from '../world/types';
import { ageOf, bandOf } from './ages';
import { Homes } from './homes';
import { Ties } from './relationships';

const STAY: readonly string[] = ['trader', 'outlaw', 'imprisoned'];

export const travellers = (journey: Pick<Journey, 'ancestries'>): number => sumOf(Object.values(journey.ancestries), totalOf);

export function embark(
  cast: Cast,
  journey: Journey,
  origin: SettlementState,
  destination: SettlementState,
  options: { seed: number; config: Settings; reserved: number; days: number; risk: number; booked: ReadonlySet<string> }
): { cast: Cast; personIds: string[] } {
  const { seed, config, reserved, days, risk, booked } = options;
  let room = Math.floor((cast.budget[destination.settlementId] ?? 0) * (1 + config.maxOverBudget)) - reserved
    - count(cast.people, (p) => p.alive && p.settlementId === destination.settlementId);
  const quota = new Map<string, number>();
  for (const [key, cohorts] of Object.entries(journey.ancestries)) {
    quota.set(`${key}|adult`, cohorts.adults);
    quota.set(`${key}|child`, cohorts.children);
  }
  const households = groupBy(cast.people.filter((p) => p.alive && !p.journeyId && p.settlementId === origin.settlementId), (p) => p.householdId);
  const ties = new Ties(cast.relationships, cast.relSeq);
  const moved = new Map<string, Person>();
  const leaving = new Set<string>();
  let slots = journey.householdSlots;
  for (const [id, members] of sortBy(households, ([key]) => key)) {
    if (members.length > room || !slots || members.some((p) => STAY.includes(p.role) || booked.has(p.id))) continue;
    const p = minBy(members.filter((x) => x.role === 'unemployed'), (x) => [x.personality.caution, x.id]);
    if (!p) continue;
    const bands = countBy(members, (x) => `${x.identity.ancestryId}|${bandOf(ageOf(x, journey.departDay, config), personRules(config, x.identity.ancestryId))}`);
    if ([...bands].some(([key, n]) => n > (quota.get(key) ?? 0))) continue;
    const weights = preferences(p.identity, p.upbringing, destination.identity, config.cultureProfiles ?? {});
    const jobs = destination.society.employment;
    const [choice] = rankOpportunities([
      { id: 'move', income: jobs.employed / Math.max(1, jobs.labourSupply), risk: Math.min(0.8, risk + days / 100), motives: { autonomy: 0.3 } },
      { id: 'stay', income: 0.62, risk: 0.1, motives: { loyalty: 0.25, continuity: 0.25 }, relationship: Math.min(0.2, 0.04 * ties.of(p.id, 'friend').length) }
    ], weights, { greed: p.personality.greed, caution: p.personality.caution, urgency: Math.max(0, 1 - origin.economy.food.security) });
    if (choice.id === 'stay') continue;
    const odds = travellers(journey) / Math.max(1, origin.society.employment.unemployed);
    if (new Random(`${seed}:${journey.id}:${p.id}:embark`).random() >= odds * Math.max(0, config.moveScale - p.personality.caution)) continue;
    for (const [key, n] of bands) quota.set(key, (quota.get(key) ?? 0) - n);
    room -= members.length;
    slots -= 1;
    leaving.add(id);
    for (const member of members) {
      const worked = member.role === 'worker';
      if (worked) ties.end(member.id, journey.departDay, ['employer'], member.businessId);
      moved.set(member.id, { ...member, journeyId: journey.id, businessId: null, profession: null, role: worked ? 'unemployed' : member.role, idleMonths: 0 });
    }
  }
  if (moved.size === 0) return { cast, personIds: [] };
  const homes = new Homes(cast.dwellings);
  return {
    personIds: [...moved.keys()],
    cast: {
      ...cast,
      people: cast.people.map((p) => moved.get(p.id) ?? p),
      households: cast.households.map((h) => {
        if (!leaving.has(h.id)) return h;
        homes.leave(h);
        return { ...h, homeId: null };
      }),
      dwellings: homes.dwellings,
      relationships: ties.items
    }
  };
}

/** The named travellers arrive and look for a home. */
export function settle(cast: Cast, journey: Journey, destination: SettlementState, seed: number): Cast {
  if (journey.personIds.length === 0) return cast;
  const party = new Set(journey.personIds);
  const id = destination.settlementId;
  const moving = indexBy(cast.people.filter((p) => party.has(p.id)), (p) => p.householdId);
  const homes = new Homes(cast.dwellings);
  const random = new Random(`${seed}:${journey.id}:home`);
  let vacant = sumOf(destination.society.housing, (h) => h.capacity) - sumOf(cast.dwellings.filter((d) => d.settlementId === id), (d) => d.households.length);
  const households = cast.households.map((house) => {
    if (!moving.has(house.id)) return house;
    const home = vacant > 0 ? homes.place(destination, house.id, random) : null;
    vacant -= 1;
    return { ...house, settlementId: id, homeId: home?.id ?? null, housing: home?.type ?? house.housing };
  });
  const people = cast.people.map((p) => (party.has(p.id)
    ? { ...p, journeyId: null, settlementId: id, visited: { ...p.visited, [id]: journey.arriveDay }, identity: { ...p.identity, polityId: destination.identity.polityId } }
    : p));
  return { ...cast, people, households, dwellings: homes.dwellings };
}
