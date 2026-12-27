/**
 * The people of a town at the start: as many as its budget of named people allows, in households like those the town
 * has, caravan masters first, and at work in its businesses in proportion to the posts filled.
 */
import { MapEconomy } from '../economy/sources';
import { nameGeneratorFor, type NameGenerator } from '../economy/names';
import { randomPersonality } from '../economy/roads';
import { familyName, givenName, hasStyles, NameBook } from '../naming/styles';
import { groupBy, sortBy, sorted } from '../numeric/collections';
import { Random } from '../numeric/random';
import { chooseAncestry, personIdentity } from '../peoples/catalog';
import { personRules } from '../peoples/physiology';
import { weightsForBand } from '../peoples/population';
import { totalOf, type AncestryNames, type Cast, type NamedHousehold, type NamePool, type Person, type Relationship, type SettlementState, type Trader } from '../simulation/types';
import type { WorldModel } from '../world/model';
import type { Settings, TownRecord } from '../world/types';
import { ageOf, birthDay, type Age } from './ages';
import { Homes } from './homes';
import { initialTies } from './kinship';
import { profileFor } from './outlook';

type Sex = Person['sex'];
const SEXES = ['female', 'male'] as const;
const otherSex = (sex: Sex): Sex => (sex === 'female' ? 'male' : 'female');

/** Adults, whether there are children, and elders, by kind of household. */
const TEMPLATES: Record<string, readonly [number, boolean, number]> = {
  multigenerational: [2, true, 1],
  'couple-with-children': [2, true, 0],
  'single-parent': [1, true, 0],
  couple: [2, false, 0],
  single: [1, false, 0],
  'elder-couple': [0, false, 2],
  'elder-single': [0, false, 1]
};

export const NEW_PERSON = {
  birthplaceId: null, journeyId: null, visited: {}, businessId: null, profession: null, traderId: null, routeId: null, profile: null,
  idleMonths: 0, releaseDay: null, retired: false, backstory: false, alive: true, deathDay: null, cause: null, events: [], timeline: [], knowledge: []
} as const;

class CastBuilder {
  public readonly people: Person[] = [];
  public readonly households: NamedHousehold[] = [];
  public readonly homes = new Homes([]);
  private readonly names: Random;
  private readonly working = new Map<string, number>();

  public constructor(
    private readonly town: SettlementState,
    private readonly pool: NamePool,
    public readonly budget: number,
    private readonly random: Random,
    private readonly config: Settings,
    private readonly seed: number
  ) {
    // A stream of its own, so who lives where is the same whatever they are called.
    this.names = new Random(`${seed}:names:${town.settlementId}:people`);
  }

  public get room(): number {
    return this.budget - this.people.length;
  }

  private household(kind: string): number {
    const id = `household:${this.town.sourceId}:${this.households.length + 1}`;
    const home = this.homes.place(this.town, id, this.random);
    const family = this.random.choice(this.pool.family);
    this.households.push({
      id,
      settlementId: this.town.settlementId,
      family: hasStyles(this.pool) ? '' : family, // else after its first member's people
      kind,
      housing: home.type,
      homeId: home.id
    });
    return this.households.length - 1;
  }

  private person(home: number, age: Age, sex: Sex, birth: number | null, trader?: Trader): Person {
    const { town, pool, random, config } = this;
    const id = `npc:${town.sourceId}:${this.people.length + 1}`;
    const ancestry = chooseAncestry(weightsForBand(town.ancestries, age), this.seed, id);
    const own = personRules(config, ancestry);
    const ages = trader ? { ...own.ages, adult: own.traderAges } : own.ages;
    const [low, high] = ages[age];
    const year = own.daysPerYear;
    const born = birth === null ? birthDay(random, age, { ...own, ages }) : Math.max(-(high + 1) * year + 1, Math.min(-low * year, birth));
    if (!this.households[home].family) this.households[home] = { ...this.households[home], family: familyName(pool, ancestry, this.names) };
    const household = this.households[home];
    let name = trader?.name;
    if (!name) {
      name = random.choice(pool.given);
      if (hasStyles(pool)) name = givenName(pool, ancestry, sex, this.names, config.naming);
    }
    const personality = trader?.personality ?? randomPersonality(random);
    const person = this.occupy({
      ...NEW_PERSON,
      id,
      name,
      family: household.family,
      sex,
      birthDay: born,
      settlementId: town.settlementId,
      birthplaceId: town.settlementId,
      householdId: household.id,
      ...personIdentity(ancestry, town.identity, town.identity, town.settlementId, household.id),
      personality,
      profile: profileFor(personality, random),
      role: trader ? 'trader' : 'unemployed',
      traderId: trader?.id ?? null,
      profession: trader ? 'caravan master' : null,
      events: [
        { day: 0, kind: 'introduced', text: `Lives in ${town.name}`, eventId: null },
        ...(trader ? [{ day: 0, kind: 'trader', text: `Caravan master on the road from ${town.name}`, eventId: null }] : [])
      ]
    }, age);
    this.people.push(person);
    return person;
  }

  private occupy(person: Person, age: Age): Person {
    if (person.role === 'trader') return person;
    if (age === 'child') return { ...person, role: 'child' };
    const { employment, businesses } = this.town.society;
    const rate = employment.labourSupply ? employment.employed / employment.labourSupply : 0;
    const works = this.random.random() < rate * (age === 'adult' ? 1 : 0.25);
    const left = (id: string, filled: number): number => filled - (this.working.get(id) ?? 0);
    const open = businesses.filter((b) => left(b.id, b.filled) > 0);
    if (works && open.length > 0) {
      const b = this.random.weighted(open, open.map((x) => left(x.id, x.filled)));
      this.working.set(b.id, (this.working.get(b.id) ?? 0) + 1);
      return { ...person, role: 'worker', businessId: b.id, profession: b.profession };
    }
    return age === 'elder' ? { ...person, role: 'retired', retired: true } : person;
  }

  public master(trader: Trader): void {
    const pair = trader.household.adults === 2;
    const home = this.household(pair ? 'couple' : 'single');
    const sex = this.random.choice(SEXES);
    const master = this.person(home, 'adult', sex, null, trader);
    if (pair && this.room > 0) this.person(home, 'adult', otherSex(sex), this.partnerBirth(master.birthDay, 'adult'));
  }

  public fill(): void {
    const { random, config } = this;
    const groups = this.town.society.households.filter((g) => g.kind in TEMPLATES && g.households);
    while (this.room > 0 && groups.length > 0) {
      const { kind } = random.weighted(groups, groups.map((g) => g.households));
      const [adults, hasChildren, elders] = TEMPLATES[kind];
      const children = hasChildren ? random.int(config.childrenPerFamily[0], config.childrenPerFamily[1]) : 0;
      const home = this.household(kind);
      const first = random.choice(SEXES);
      const grown: Person[] = [];
      const ages: Age[] = [...Array<Age>(adults).fill('adult'), ...Array<Age>(elders).fill('elder')];
      for (const age of ages) {
        if (this.room <= 0) break;
        // A partner is within a few years of the first adult; an elder in a family is a generation older.
        const birth = grown.length === 0 ? null : this.partnerBirth(grown[0].birthDay, age);
        grown.push(this.person(home, age, grown.length === 0 ? first : otherSex(first), birth));
      }
      for (const birth of this.childBirths(grown, children)) {
        if (this.room <= 0) break;
        this.person(home, 'child', random.choice(SEXES), birth);
      }
    }
  }

  private partnerBirth(first: number, band: Age): number {
    const { random, config } = this;
    const [low, high] = config.ages[band];
    const year = config.daysPerYear;
    const age = Math.floor(-first / year) + random.int(-config.partnerAgeGap, config.partnerAgeGap);
    return -(Math.max(low, Math.min(high, age)) * year + random.int(0, year - 1));
  }

  /** Born after the youngest parent was old enough, and late enough to be children still. */
  private childBirths(grown: readonly Person[], count: number): number[] {
    const { config } = this;
    const young = grown.filter((p) => ageOf(p, 0, config) < config.ages.elder[0]);
    const parents = young.length > 0 ? young : grown;
    if (parents.length === 0 || !count) return [];
    const year = config.daysPerYear;
    const earliest = Math.max(Math.max(...parents.map((p) => p.birthDay)) + config.parentMinAge * year, -(config.ages.child[1] + 1) * year + 1);
    return earliest > 0 ? [] : sorted(Array.from({ length: count }, () => this.random.int(earliest, 0)));
  }
}

/** Names for each ancestry that lives in the town. */
function ancestryNames(naming: Settings | undefined, culture: NameGenerator, town: SettlementState, seed: number): Record<string, AncestryNames> {
  if (!naming) return {};
  const book = new NameBook(naming, culture);
  const present = sorted(Object.keys(town.ancestries).filter((key) => totalOf(town.ancestries[key]) > 0));
  return Object.fromEntries((present.length > 0 ? present : ['unspecified']).map((key) => [key, book.pool(key, new Random(`${seed}:names:${town.settlementId}:${key}`))]));
}

/** Some of the grown came from elsewhere: one of the nearest towns of the same culture. */
function origins(world: WorldModel, people: readonly Person[], seed: number, config: Settings): { people: Person[]; places: Record<string, string> } {
  const random = new Random(`${seed}:origins`);
  const places: Record<string, string> = {};
  const near = new Map<string, TownRecord[]>();
  const candidates = (id: string): TownRecord[] => {
    let found = near.get(id);
    if (!found) {
      const here = world.towns.get(id) as TownRecord;
      const others = world.audit.settlements.filter((t) => t.id !== id);
      const kin = others.filter((t) => t.cultureId === here.cultureId);
      found = sortBy(kin.length > 0 ? kin : others, (t) => [(t.x - here.x) ** 2 + (t.y - here.y) ** 2, t.sourceId]).slice(0, config.originCandidates);
      near.set(id, found);
    }
    return found;
  };
  return {
    places,
    people: people.map((p) => {
      if (p.role === 'child' || random.random() < config.originLocalShare) return p;
      const birthplace = random.choice(candidates(p.settlementId));
      places[birthplace.id] = birthplace.name;
      return { ...p, birthplaceId: birthplace.id };
    })
  };
}

export function initialCast(world: WorldModel, towns: readonly SettlementState[], traders: readonly Trader[], seed: number, config: Settings): Cast {
  const source = new MapEconomy(world);
  const people: Person[] = [];
  const households: NamedHousehold[] = [];
  const dwellings: Cast['dwellings'][number][] = [];
  const names: Record<string, NamePool> = {};
  const seq: Record<string, number> = {};
  const budget: Record<string, number> = {};
  const masters = groupBy(traders.filter((t) => t.active), (t) => t.settlementId);
  for (const town of towns) {
    const random = new Random(`${seed}:people:${town.settlementId}`);
    const culture = nameGeneratorFor(world.document, source.cultureOf(town.sourceId));
    const list = (size: number): string[] => Array.from({ length: size }, () => culture.name(random, config.namePool.maxLength));
    const given = list(config.namePool.given);
    const pool: NamePool = { given, family: list(config.namePool.family), styles: ancestryNames(config.naming, culture, town, seed) };
    const builder = new CastBuilder(town, pool, world.named.get(town.settlementId) ?? 0, random, config, seed);
    for (const trader of masters.get(town.settlementId) ?? []) {
      if (builder.room <= 0) break;
      builder.master(trader);
    }
    builder.fill();
    people.push(...builder.people);
    households.push(...builder.households);
    dwellings.push(...builder.homes.dwellings);
    names[town.settlementId] = pool;
    seq[town.settlementId] = builder.people.length;
    budget[town.settlementId] = builder.budget;
  }
  const born = origins(world, people, seed, config);
  const ties = initialTies(born.people, new Map(households.map((h) => [h.id, h.kind])), traders, seed, config);
  const relationships: Relationship[] = ties.items;
  return { people: born.people, households, dwellings, names, seq, budget, places: born.places, relationships, relSeq: ties.seq, deaths: 0, births: 0, arrivals: 0 };
}
