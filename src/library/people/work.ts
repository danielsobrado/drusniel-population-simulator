/** How named people find work and lose it, and how some take to the road instead. */
import { countBy, groupBy, maxBy, minBy } from '../numeric/collections';
import { Random } from '../numeric/random';
import { preferences, rankOpportunities } from '../peoples/decisions';
import { personRules } from '../peoples/physiology';
import type { Business, Incident, Person, Route, SettlementState } from '../simulation/types';
import { ageOf } from './ages';
import type { Month } from './month';

/** What a month in the life of somebody depends on in their town. */
export interface TownWork {
  readonly town: SettlementState;
  readonly businesses: ReadonlyMap<string, Business>;
  /** Named workers of each business. */
  readonly named: Map<string | null, number>;
  readonly routes: ReadonlyMap<string, Route>;
  /** Named outlaws on each road. */
  readonly outlaws: Map<string | null, number>;
  readonly unemployment: number;
}

const change = (counts: Map<string | null, number>, key: string | null, by: number): void => void counts.set(key, (counts.get(key) ?? 0) + by);

export function townWork(m: Month, towns: readonly SettlementState[], routes: readonly Route[]): Map<string, TownWork> {
  const alive = [...m.people.values()].filter((p) => p.alive);
  const workers = groupBy(alive.filter((p) => p.role === 'worker'), (p) => p.settlementId);
  const outlaws = countBy(alive.filter((p) => p.role === 'outlaw'), (p) => p.routeId);
  const roads = groupBy(routes, (r) => r.settlementId);
  return new Map(towns.map((town) => {
    const { unemployed, labourSupply } = town.society.employment;
    const own = roads.get(town.settlementId) ?? [];
    return [town.settlementId, {
      town,
      businesses: new Map(town.society.businesses.map((b) => [b.id, b])),
      named: countBy(workers.get(town.settlementId) ?? [], (p) => p.businessId),
      routes: new Map(own.map((r) => [r.id, r])),
      outlaws: new Map(own.map((r) => [r.id, outlaws.get(r.id) ?? 0])),
      unemployment: labourSupply ? unemployed / labourSupply : 0
    }];
  }));
}

function hire(p: Person, b: Business, at: TownWork, m: Month): void {
  change(at.named, b.id, 1);
  const tie = m.ties.add('employer', b.id, p.id, m.day);
  const hired = m.note(p, 'hired', `Hired as ${b.profession} at ${b.name}`, {
    related: { businessId: b.id, ties: [tie.id], facts: { profession: b.profession, monthsIdle: p.idleMonths } }
  }, { role: 'worker', businessId: b.id, profession: b.profession, idleMonths: 0 });
  if (ageOf(p, m.day, m.config) > m.config.apprenticeUntilAge) return;
  const mentor = minBy(
    [...m.people.values()].filter((x) => x.alive && x.id !== p.id && x.businessId === b.id && x.profession === b.profession && ageOf(x, m.day, m.config) >= 30),
    (x) => x.birthDay
  );
  if (!mentor) return;
  const learning = m.ties.add('mentor', mentor.id, p.id, m.day, null, { businessId: b.id });
  m.incidents.push({
    kind: 'apprenticeship-started',
    message: `${p.name} ${p.family} began learning the ${b.profession}'s trade under ${mentor.name} ${mentor.family}`,
    settlementId: hired.settlementId,
    businessId: b.id,
    participants: [{ personId: p.id, role: 'apprentice' }, { personId: mentor.id, role: 'mentor' }],
    ties: [learning.id]
  });
}

export function loseWork(p: Person, m: Month, text: string, related: Partial<Incident>): Person {
  m.ties.end(p.id, m.day, ['employer'], p.businessId);
  return m.note(p, 'lost-work', text, { related }, { role: 'unemployed', businessId: null, profession: null, idleMonths: 0 });
}

export function takeToTheRoad(p: Person, route: Route, town: SettlementState, m: Month): void {
  const [way, band] = route.mode === 'sea' ? ['sea lane', 'pirates'] : ['road', 'bandits'];
  m.note(p, 'outlaw', `Took to the ${way} with the ${band}`, {
    message: `${p.name} ${p.family} of ${town.name} took to the ${way} to ${route.centerName} after ${p.idleMonths} months without work`,
    related: { routeId: route.id, facts: { monthsIdle: p.idleMonths } }
  }, { role: 'outlaw', routeId: route.id });
}

/** Named workers whose post went when their town was left with fewer hands lose it, the last to come first. */
export function unseat(m: Month, towns: readonly SettlementState[]): void {
  for (const town of towns) {
    const filled = new Map(town.society.businesses.map((b) => [b.id, b]));
    const workers = [...m.people.values()].filter((p) => p.alive && p.role === 'worker' && p.settlementId === town.settlementId);
    const named = countBy(workers, (p) => p.businessId);
    for (const p of workers.reverse()) {
      const b = filled.get(p.businessId as string) as Business;
      if ((named.get(b.id) ?? 0) <= b.filled) continue;
      change(named, b.id, -1);
      loseWork(p, m, `Let go by ${b.name}`, { businessId: b.id });
    }
  }
}

/** The post that suits somebody of their culture best; without one, any. */
function choosePost(p: Person, posts: readonly Business[], at: TownWork, m: Month, random: Random): Business {
  const left = (b: Business): number => b.filled - (at.named.get(b.id) ?? 0);
  const weights = preferences(p.identity, p.upbringing, at.town.identity, m.config.cultureProfiles ?? {});
  if (Object.keys(weights).length === 0) return random.weighted(posts, posts.map(left));
  const byKind = new Map<string, Business>();
  for (const b of posts) {
    const known = byKind.get(b.kind);
    // One of each kind is weighed: the first, or by later rules whichever has the most posts open.
    if (!known || (m.realism.spreadHires && left(b) > left(known))) byKind.set(b.kind, b);
  }
  const best = Math.max(1, ...[...byKind.values()].map((b) => b.wage));
  const prior = new Map(m.ties.of(p.id, 'employer', { ended: true }).filter((t) => t.b === p.id).map((t) => [t.a, t.trust]));
  const options = [...byKind.values()].map((b) => ({
    id: b.id,
    income: b.wage / best,
    risk: b.sector === 'security' ? 0.45 : 0.15,
    motives: {
      apprenticeship: Number(b.sector === 'crafts'),
      durability: Number(b.sector === 'crafts'),
      stewardship: Number(b.kind === 'farm' || b.kind === 'woodcutter'),
      discretion: Number(b.kind === 'temple' || b.kind === 'garrison'),
      autonomy: Number(b.kind === 'market-stall')
    },
    relationship: prior.get(b.id) ?? 0
  }));
  const [first] = rankOpportunities(options, weights, {
    greed: p.personality.greed,
    caution: p.personality.caution,
    urgency: Math.max(0, 1 - at.town.economy.food.security),
    variation: 0.5 + random.random()
  });
  return at.businesses.get(first.id) as Business;
}

function work(p: Person, at: TownWork, m: Month, random: Random): void {
  const { config: c } = m;
  if (p.role === 'worker') {
    const business = at.businesses.get(p.businessId ?? '');
    if (!business || (at.named.get(p.businessId) ?? 0) > business.filled) {
      change(at.named, p.businessId, -1);
      const what = business ? `${business.name} let workers go` : 'their workplace closed';
      loseWork(p, m, `Lost work: ${what}`, { businessId: p.businessId, facts: { closed: !business } });
    } else if (random.random() < c.loseWorkPerMonth * at.unemployment) {
      change(at.named, p.businessId, -1);
      loseWork(p, m, `Let go by ${business.name}`, { businessId: p.businessId });
    }
    return;
  }
  if (p.role !== 'unemployed') return;
  const idle = { ...p, idleMonths: p.idleMonths + 1 };
  m.people.set(p.id, idle);
  if (random.random() < c.findWorkPerMonth * (1 - at.unemployment) * (0.75 + 0.5 * p.personality.caution)) {
    const posts = [...at.businesses.values()].filter((b) => b.filled > (at.named.get(b.id) ?? 0));
    if (posts.length > 0) {
      hire(idle, choosePost(idle, posts, at, m, random), at, m);
      return;
    }
  }
  const o = c.outlaw;
  if (at.routes.size > 0 && idle.idleMonths >= o.idleMonths && p.personality.honesty <= o.maxHonesty && p.personality.greed >= o.minGreed
      && random.random() < o.chance) {
    // The band with the most room for another named member draws them.
    const route = maxBy(at.routes.values(), (r) => [r.bandits - (at.outlaws.get(r.id) ?? 0), r.id]) as Route;
    change(at.outlaws, route.id, 1);
    takeToTheRoad(idle, route, at.town, m);
  }
}

function outlaw(p: Person, at: TownWork, m: Month, random: Random): void {
  const route = at.routes.get(p.routeId ?? '');
  const home = { role: 'unemployed', routeId: null, idleMonths: 0 } as const;
  if (!route || route.bandits < (at.outlaws.get(p.routeId) ?? 0)) {
    change(at.outlaws, p.routeId, -1);
    m.note(p, 'came-home', 'Came home when the band broke up', { related: { routeId: p.routeId } }, home);
  } else if (random.random() < route.removed / Math.max(1, route.bandits + route.removed)) {
    change(at.outlaws, route.id, -1);
    m.note(p, 'caught', 'Caught by a patrol and imprisoned', {
      message: `${p.name} ${p.family}, outlaw on the ${at.town.name} road, was caught and imprisoned`,
      related: { routeId: route.id, facts: { prisonDays: m.config.prisonDays } }
    }, { role: 'imprisoned', routeId: null, releaseDay: m.day + m.config.prisonDays });
  } else if (random.random() < m.config.outlaw.giveUpPerMonth) {
    change(at.outlaws, route.id, -1);
    m.note(p, 'came-home', "Gave up the outlaw's life and came home", { related: { routeId: p.routeId } }, home);
  }
}

/** One month of somebody's life: growing up, prison, work, the road and old age. */
export function live(p: Person, at: TownWork, m: Month): void {
  const own = personRules(m.config, p.identity.ancestryId);
  const random = new Random(`${m.seed}:${m.day}:${p.id}`);
  const age = ageOf(p, m.day, m.config);
  if (p.role === 'imprisoned' && m.day >= (p.releaseDay ?? 0)) {
    m.note(p, 'released', 'Released from prison', {}, { role: 'unemployed', releaseDay: null, idleMonths: 0 });
  } else if (p.role === 'child' && age >= own.ages.adult[0]) {
    m.note(p, 'came-of-age', `Came of age at ${age}`, {}, { role: 'unemployed', idleMonths: 0 });
  } else if (p.role === 'worker' && age >= own.retireFrom && !p.retired) {
    if (random.random() < own.retireChance * (1 - 0.5 * p.personality.greed)) {
      change(at.named, p.businessId, -1);
      m.ties.end(p.id, m.day, ['employer'], p.businessId);
      m.note(p, 'retired', `Retired from ${p.profession} work at ${age}`, { related: { businessId: p.businessId } },
        { role: 'retired', retired: true, businessId: null, profession: null });
    } else {
      const staying = { ...p, retired: true };
      m.people.set(p.id, staying);
      work(staying, at, m, random);
    }
  } else if (p.role === 'trader' && p.traderId && !m.traders.get(p.traderId)?.active) {
    // The economy has recorded the dismissal already.
    m.note(p, 'dismissed', 'Let go as caravan master', { emit: false }, { role: 'unemployed', traderId: null, profession: null, idleMonths: 0 });
  } else if (p.role === 'outlaw') {
    outlaw(p, at, m, random);
  } else {
    work(p, at, m, random);
  }
}
