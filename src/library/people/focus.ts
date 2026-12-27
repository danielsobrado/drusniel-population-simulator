import { randomPersonality } from '../economy/roads';
import { familyName, givenName, hasStyles } from '../naming/styles';
import { Random } from '../numeric/random';
import { chooseAncestry, personIdentity } from '../peoples/catalog';
import { personRules } from '../peoples/physiology';
import { weightsForBand } from '../peoples/population';
import type { Person, Route, SettlementState } from '../simulation/types';
import { birthDay } from './ages';
import { NEW_PERSON } from './generate';
import type { Month } from './month';
import { profileFor } from './outlook';

/**
 * Somebody whom the town's population already counted comes into focus as a named person; nobody is invented.
 * `route`: somebody without work who has joined the outlaws on that road.
 */
export function promote(town: SettlementState, m: Month, working: Map<string | null, number>, route: Route | null = null): Person {
  const random = new Random(`${m.seed}:${m.day}:${town.settlementId}:focus:${m.counter}`);
  m.counter += 1;
  const { cohorts, society } = town;
  const old = random.random() < cohorts.elders / Math.max(1, cohorts.adults + cohorts.elders);
  const band = old && !route ? 'elder' : 'adult';
  const id = m.nextId(town);
  const ancestry = chooseAncestry(weightsForBand(town.ancestries, band), m.seed, id);
  const pool = m.cast.names[town.settlementId];
  let family = random.choice(pool.family);
  const names = new Random(`${m.seed}:${id}:name`);
  if (hasStyles(pool)) family = familyName(pool, ancestry, names);
  const householdId = `household:${town.sourceId}:f${m.day}-${m.counter}`;
  const home = m.homes.place(town, householdId, random);
  m.households.push({ id: householdId, settlementId: town.settlementId, family, kind: 'single', housing: home.type, homeId: home.id });
  const personality = randomPersonality(random);
  const { employed, labourSupply } = society.employment;
  const left = (b: { id: string; filled: number }): number => b.filled - (working.get(b.id) ?? 0);
  const posts = society.businesses.filter((b) => left(b) > 0);
  const works = !route && posts.length > 0 && random.random() < (labourSupply ? employed / labourSupply : 0) * (band === 'adult' ? 1 : 0.25);
  const business = works ? random.weighted(posts, posts.map(left)) : null;
  if (business) working.set(business.id, (working.get(business.id) ?? 0) + 1);
  const role = business ? 'worker' : route ? 'outlaw' : band === 'elder' ? 'retired' : 'unemployed';
  let name = random.choice(pool.given);
  const sex = random.choice(['female', 'male'] as const);
  if (hasStyles(pool)) name = givenName(pool, ancestry, sex, names, m.config.naming);
  const person: Person = {
    ...NEW_PERSON,
    id,
    name,
    family,
    sex,
    birthDay: m.day + birthDay(random, band, personRules(m.config, ancestry)),
    settlementId: town.settlementId,
    birthplaceId: m.realism.newcomersKnowBirthplace ? town.settlementId : null,
    householdId,
    role,
    ...personIdentity(ancestry, town.identity, town.identity, town.settlementId, null),
    businessId: business?.id ?? null,
    profession: business?.profession ?? null,
    routeId: route?.id ?? null,
    retired: role === 'retired',
    personality,
    profile: profileFor(personality, random)
  };
  if (business) m.ties.add('employer', business.id, id, m.day);
  const among = route ? `the outlaws on the road to ${route.centerName}` : `${town.name}'s people`;
  return m.note(person, 'promoted', `Came into focus as one of ${among}`, {
    related: { ...(route ? { routeId: route.id } : {}), source: 'inferred', householdId, facts: { band } }
  });
}
