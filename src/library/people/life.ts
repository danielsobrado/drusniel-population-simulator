/**
 * A month among the named people, in order: deaths; growing up, work, the road and prison; camps; marriages and births;
 * friendships; caravan posts; and people who come into focus where a town has too few.
 */
import { CAMP } from '../economy/bandits';
import { countBy, groupBy, sortBy, sorted } from '../numeric/collections';
import { Random } from '../numeric/random';
import type { Cast, Incident, SettlementState, Trade } from '../simulation/types';
import type { Rules } from '../world/types';
import { births, bury, deaths, marriages } from './family';
import { promote } from './focus';
import { Month } from './month';
import { fillCaravanPosts } from './posts';
import { live, takeToTheRoad, townWork } from './work';

/** People a town has room for by name, beyond those it has and those on their way. */
const roomIn = (m: Month, id: string, alive: ReadonlyMap<string, number>, reserved: ReadonlyMap<string, number>): number =>
  Math.floor((m.budget[id] ?? 0) * (1 + m.config.maxOverBudget)) - (alive.get(id) ?? 0) - (reserved.get(id) ?? 0);

const living = (m: Month): Map<string, number> => countBy([...m.people.values()].filter((p) => p.alive), (p) => p.settlementId);

/**
 * Names whoever has joined a camp whose men are known by name: the least honest without work, then others as far as
 * the town has room. The fewest that a camp keeps are found all the same, and the town's budget grows by them.
 */
function muster(m: Month, towns: readonly SettlementState[], trade: Trade, reserved: ReadonlyMap<string, number>): number {
  const camps = new Map(trade.routes.filter((r) => r.lair === CAMP).map((r) => [r.settlementId, r]));
  if (camps.size === 0) return 0;
  const { camps: config } = m.economy;
  const most: number = config.band[1];
  const alive = living(m);
  const everyone = [...m.people.values()].filter((p) => p.alive);
  const named = countBy(everyone.filter((p) => p.role === 'outlaw'), (p) => p.routeId);
  let joined = 0;
  for (const town of towns) {
    const id = town.settlementId;
    const route = camps.get(id);
    if (!route) continue;
    const room = Math.max(0, roomIn(m, id, alive, reserved));
    const band = Math.min(route.bandits, most);
    let wanted = band - (named.get(route.id) ?? 0);
    const idle = sortBy(
      everyone.filter((p) => p.role === 'unemployed' && p.settlementId === id && !p.journeyId && p.personality.honesty <= config.honesty && p.events.at(-1)?.day !== m.day),
      (p) => [p.personality.honesty, p.id]
    );
    for (const p of idle.slice(0, Math.max(0, wanted))) {
      takeToTheRoad(p, route, town, m);
      wanted -= 1;
    }
    const short = Math.max(0, Math.min(route.floor, route.bandits) - (band - wanted) - room);
    m.budget[id] = (m.budget[id] ?? 0) + short;
    for (let n = Math.min(room + short, wanted); n > 0; n -= 1) {
      promote(town, m, new Map(), route);
      joined += 1;
    }
  }
  return joined;
}

function friendships(m: Month): void {
  const staffs = groupBy([...m.people.values()].filter((p) => p.alive && p.role === 'worker' && p.businessId), (p) => p.businessId as string);
  for (const [business, people] of sortBy(staffs, ([id]) => id)) {
    if (people.length < 2) continue;
    const staff = sortBy(people, (p) => p.id).map((person) => ({
      person,
      friends: m.ties.of(person.id, 'friend').length,
      since: m.ties.of(person.id, 'employer').filter((t) => t.b === person.id).map((t) => t.since)
    }));
    staff.forEach((a, i) => {
      for (const b of staff.slice(i + 1)) {
        if (a.friends >= 3) return;
        if (b.friends >= 3 || m.ties.linked(a.person.id, b.person.id, 'friend')) continue;
        const since = [...a.since, ...b.since];
        if (since.length < 2 || m.day - Math.max(...since) < m.config.daysPerYear) continue;
        if (new Random(`${m.seed}:${m.day}:${a.person.id}:${b.person.id}:friend`).random() >= m.config.friendshipPerMonth) continue;
        const tie = m.ties.add('friend', a.person.id, b.person.id, m.day, null, { businessId: business });
        a.friends += 1;
        b.friends += 1;
        m.incidents.push({
          kind: 'friendship',
          message: `${a.person.name} ${a.person.family} and ${b.person.name} ${b.person.family} became friends at work`,
          settlementId: a.person.settlementId,
          businessId: business,
          ties: [tie.id],
          participants: [{ personId: a.person.id, role: 'friend' }, { personId: b.person.id, role: 'friend' }]
        });
      }
    });
  }
}

export function peopleMonth(
  cast: Cast,
  towns: readonly SettlementState[],
  trade: Trade,
  { day, seed, rules, reserved }: { day: number; seed: number; rules: Rules; reserved: ReadonlyMap<string, number> }
): { cast: Cast; trade: Trade; incidents: Incident[] } {
  const m = new Month(cast, trade, day, seed, rules);
  let residents = groupBy(m.people.values(), (p) => p.settlementId);
  let died = 0;
  for (const town of towns) {
    for (const id of sorted(deaths(residents.get(town.settlementId) ?? [], town, m))) {
      bury(m.person(id), m, town.economy.food.security < 1);
      died += 1;
    }
  }
  const work = townWork(m, towns, trade.routes);
  for (const p of [...m.people.values()]) {
    const at = work.get(p.settlementId);
    if (p.alive && !p.journeyId && at) live(p, at, m);
  }
  let focused = muster(m, towns, trade, reserved);
  let born = 0;
  residents = groupBy(m.people.values(), (p) => p.settlementId);
  const alive = living(m);
  for (const town of towns) {
    const ids = (residents.get(town.settlementId) ?? []).map((p) => p.id);
    marriages(ids, town, m);
    born += births(ids, town, m, roomIn(m, town.settlementId, alive, reserved));
  }
  friendships(m);
  const posts = fillCaravanPosts(trade, towns, m);
  const named = countBy([...m.people.values()].filter((p) => p.alive && p.role === 'worker'), (p) => p.businessId);
  const now = living(m);
  for (const town of towns) {
    for (let n = (m.budget[town.settlementId] ?? 0) - (now.get(town.settlementId) ?? 0); n > 0; n -= 1) {
      promote(town, m, named);
      focused += 1;
    }
  }
  const lived = new Set([...m.people.values()].filter((p) => p.alive).map((p) => p.householdId));
  m.households.forEach((h, i) => {
    if (!h.homeId || lived.has(h.id)) return;
    m.homes.leave(h);
    m.households[i] = { ...h, homeId: null };
  });
  return {
    cast: m.result({ deaths: cast.deaths + died, births: cast.births + born, arrivals: cast.arrivals + focused }),
    trade: posts,
    incidents: m.incidents
  };
}
