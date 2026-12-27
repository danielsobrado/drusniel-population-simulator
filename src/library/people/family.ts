/**
 * Deaths, marriages and births of named people. A named death is one of the town's deaths of that age and people this
 * month, and a named birth one of its births, to a named couple.
 */
import { randomPersonality } from '../economy/roads';
import { givenName, hasStyles } from '../naming/styles';
import { minBy, sortBy, unique } from '../numeric/collections';
import { Random } from '../numeric/random';
import { personIdentity } from '../peoples/catalog';
import { personRules } from '../peoples/physiology';
import type { Participant, Person, SettlementState } from '../simulation/types';
import { ageOf, bandOf, COHORT_OF, type Age } from './ages';
import { NEW_PERSON } from './generate';
import type { Month } from './month';
import { profileFor } from './outlook';

const nameOf = (p: Person): string => `${p.name} ${p.family}`;

/** Who of these residents dies this month. */
export function deaths(residents: readonly Person[], town: SettlementState, m: Month): string[] {
  const dead: string[] = [];
  const present = residents.filter((p) => p.alive && !p.journeyId);
  for (const [ancestry, byBand] of Object.entries(town.vitals.deathsByAncestry)) {
    const cohorts = town.ancestries[ancestry] ?? town.cohorts;
    const own = personRules(m.config, ancestry);
    for (const band of Object.keys(COHORT_OF) as Age[]) {
      const toll = byBand[COHORT_OF[band]] ?? 0;
      if (!toll) continue;
      const pool = present.filter((p) => p.identity.ancestryId === ancestry && bandOf(ageOf(p, m.day, m.config), own) === band);
      const rate = toll / Math.max(1, cohorts[COHORT_OF[band]] + toll);
      let taken = 0;
      for (const p of sortBy(pool, (x) => x.id)) {
        if (taken >= toll) break;
        if (new Random(`${m.seed}:${m.day}:${p.id}:death`).random() < rate * (p.role === 'outlaw' ? 2 : 1)) {
          dead.push(p.id);
          taken += 1;
        }
      }
    }
  }
  return dead;
}

/** A death by somebody's hand. */
export interface Killing {
  readonly told: string;
  readonly cause: string;
}

/** Records a death with everyone it bereaves, and ends the ties. */
export function bury(person: Person, m: Month, foodShortage: boolean, killing?: Killing): Person {
  const { ties } = m;
  const { id } = person;
  const age = ageOf(person, m.day, m.config);
  const spouse = ties.spouse(id);
  const participants: Participant[] = [
    { personId: id, role: 'deceased' },
    ...(spouse ? [{ personId: spouse, role: 'widowed' }] : []),
    ...ties.children(id).filter((x) => m.alive(x)).map((personId) => ({ personId, role: 'child' })),
    ...ties.parents(id).filter((x) => m.alive(x)).map((personId) => ({ personId, role: 'parent' }))
  ];
  ties.end(id, m.day, ['spouse', 'employer', 'friend', 'rival', 'mentor']);
  return m.note(person, 'died', killing ? `Slain at ${age}` : `Died at ${age}`, {
    message: killing?.told ?? `${nameOf(person)} died at ${age}`,
    related: { participants, householdId: person.householdId, facts: { age, duringFoodShortage: foodShortage } }
  }, {
    alive: false,
    deathDay: m.day,
    cause: killing ? killing.cause : person.role === 'outlaw' ? 'while an outlaw' : 'cause not recorded',
    businessId: null
  });
}

export function marriages(residents: readonly string[], town: SettlementState, m: Month): void {
  const { config: c, ties } = m;
  const singles = sortBy(residents.map((id) => m.person(id)).filter((p) => {
    const age = ageOf(p, m.day, c);
    return p.alive && !p.journeyId && age >= c.marryFromAge && age <= c.marryUntilAge
      && !['outlaw', 'imprisoned', 'child'].includes(p.role) && ties.spouse(p.id) === null;
  }), (p) => p.id);
  const taken = new Set<string>();
  for (const p of singles) {
    if (taken.has(p.id)) continue;
    const options = singles.filter((q) => !taken.has(q.id) && q.id !== p.id && q.sex !== p.sex
      && Math.abs(q.birthDay - p.birthDay) <= c.partnerAgeGap * c.daysPerYear && !(m.realism.kinDoNotMarry && ties.closeKin(p.id, q.id)));
    if (options.length === 0) continue;
    const friends = options.filter((q) => ties.linked(p.id, q.id, 'friend'));
    const random = new Random(`${m.seed}:${m.day}:${p.id}:marry`);
    if (random.random() >= c.marriagePerMonth * (friends.length > 0 ? 3 : 1)) continue;
    const q = minBy(friends.length > 0 ? friends : options, (x) => [Math.abs(x.birthDay - p.birthDay), x.id]) as Person;
    taken.add(p.id).add(q.id);
    m.counter += 1;
    const id = `household:${town.sourceId}:m${m.day}-${m.counter}`;
    const home = m.homes.place(town, id, random);
    for (const x of [p, q]) {
      const old = m.households.find((h) => h.id === x.householdId);
      const others = residents.some((r) => {
        const o = m.person(r);
        return o.householdId === x.householdId && o.alive && o.id !== p.id && o.id !== q.id;
      });
      if (old && !others) m.homes.leave(old);
    }
    m.households.push({ id, settlementId: town.settlementId, family: p.family, kind: 'couple', housing: home.type, homeId: home.id });
    const tie = ties.add('spouse', p.id, q.id, m.day);
    const parents = unique([...ties.parents(p.id), ...ties.parents(q.id)]).filter((x) => m.alive(x));
    const participants: Participant[] = [
      { personId: p.id, role: 'spouse' },
      { personId: q.id, role: 'spouse' },
      ...parents.map((personId) => ({ personId, role: 'parent' }))
    ];
    for (const [x, partner] of [[p, q], [q, p]]) {
      m.note(x, 'married', `Married ${nameOf(partner)}`, {
        emit: x === p,
        message: `${nameOf(p)} and ${nameOf(q)} married in ${town.name}`,
        related: { participants, householdId: id, ties: [tie.id] }
      }, { householdId: id });
    }
  }
}

function fertile(person: Person, m: Month): boolean {
  const own = personRules(m.config, person.identity.ancestryId);
  const [low, high] = own.fertilityAges ?? [own.parentMinAge, 45];
  const age = ageOf(person, m.day, own);
  return age >= low && age <= high;
}

/** Children of named couples, as far as the town's births this month and its room for named people go. */
export function births(residents: readonly string[], town: SettlementState, m: Month, room: number): number {
  const { config: c, ties } = m;
  const { vitals } = town;
  if (vitals.births <= 0 || room <= 0) return 0;
  const carried = (c.pregnancyMonths ?? 0) * c.daysPerMonth;
  const rate = vitals.births / Math.max(1, town.cohorts.adults / 2);
  const left: Record<string, number> = { ...vitals.birthsByAncestry };
  const counted = Object.keys(left).length > 0;
  const mothers = sortBy(residents.map((id) => m.person(id)).filter(
    (p) => p.alive && !p.journeyId && p.sex === 'female' && p.role !== 'child' && fertile(p, m) && ties.spouse(p.id)
  ), (p) => p.id);
  let born = 0;
  for (const mother of mothers) {
    const ancestry = mother.identity.ancestryId;
    if (counted && !left[ancestry]) continue;
    const father = m.people.get(ties.spouse(mother.id) as string);
    if (born >= Math.min(room, vitals.births) || !father?.alive || father.householdId !== mother.householdId) continue;
    const children = ties.children(mother.id);
    const last = Math.max(-Infinity, ...children.flatMap((x) => m.people.get(x)?.birthDay ?? []));
    if (m.day - ties.of(mother.id, 'spouse')[0].since < carried || m.day - last < carried) continue;
    const random = new Random(`${m.seed}:${m.day}:${mother.id}:birth`);
    if (random.random() >= rate) continue;
    const id = m.nextId(town);
    const personality = randomPersonality(random);
    const pool = m.cast.names[town.settlementId];
    let name = random.choice(pool.given);
    const sex = random.choice(['female', 'male'] as const);
    if (hasStyles(pool)) name = givenName(pool, ancestry, sex, new Random(`${m.seed}:${m.day}:${mother.id}:name`), c.naming);
    const child: Person = {
      ...NEW_PERSON,
      id,
      name,
      family: m.households.find((h) => h.id === mother.householdId)?.family ?? mother.family,
      sex,
      birthDay: m.day,
      settlementId: town.settlementId,
      birthplaceId: town.settlementId,
      householdId: mother.householdId,
      role: 'child',
      ...personIdentity(ancestry, mother.identity, town.identity, town.settlementId, mother.householdId),
      personality,
      profile: profileFor(personality, random)
    };
    const ofFather = ties.children(father.id);
    const siblings = children.filter((x) => ofFather.includes(x) && m.alive(x));
    const made = [
      ties.add('parent', mother.id, id, m.day),
      ties.add('parent', father.id, id, m.day),
      ...siblings.map((x) => ties.add('sibling', x, id, m.day))
    ];
    m.note(child, 'born', `Born to ${mother.name} and ${nameOf(father)}`, {
      related: {
        participants: [{ personId: id, role: 'newborn' }, { personId: mother.id, role: 'mother' }, { personId: father.id, role: 'father' }],
        householdId: mother.householdId,
        ties: made.map((t) => t.id)
      }
    });
    born += 1;
    if (counted) left[ancestry] -= 1;
  }
  return born;
}
