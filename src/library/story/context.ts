/** Everything the record holds about one person: all that may be told of them, and nothing else. */
import type { HistoryArchive } from '../history/archive';
import { BLAMED, MET } from '../history/recorder';
import { groupBy, indexBy, sortBy, sorted, unique } from '../numeric/collections';
import { round } from '../numeric/python';
import { ageOf } from '../people/ages';
import { regardOf, type Regard } from '../people/regard';
import { otherEnd, Ties } from '../people/relationships';
import { profileKey } from '../peoples/catalog';
import { preferences } from '../peoples/decisions';
import type { Upbringing } from '../peoples/types';
import { ago, dateFor } from '../simulation/calendar';
import { readyRules } from '../simulation/rules';
import type { HistoryEvent, Knowledge, NamedHousehold, Person, Personality, Profile, ScenarioState, SettlementState, TieKind } from '../simulation/types';
import type { Rules, Settings } from '../world/types';
import { hooksOf, outlookOf, type Hook, type Outlook } from './outlook';

export type Tier = 'major' | 'standard' | 'basic';

export interface StoryEvent {
  readonly id: string;
  readonly day: number;
  readonly date: string;
  readonly precision: HistoryEvent['datePrecision'];
  readonly kind: string;
  readonly category: string;
  readonly summary: string;
  readonly source: HistoryEvent['source'];
  readonly importance: number;
  readonly role: string | null;
  readonly causedBy: readonly string[];
}

export interface StoryTie {
  readonly kind: TieKind;
  /** `from`: the person is the kind of the other; `to`: the other way round. */
  readonly direction: 'from' | 'to';
  readonly with: string;
  readonly name: string;
  readonly alive: boolean;
  readonly since: string;
  readonly until: string | null;
  readonly trust: number;
  readonly origin: string | null;
}

export interface PersonContext {
  readonly personId: string;
  readonly tier: Tier;
  readonly targets: Settings;
  readonly asOf: string;
  readonly identity: {
    readonly name: string;
    readonly sex: Person['sex'];
    readonly age: number | null;
    readonly born: string;
    readonly birthplace: string;
    readonly culture: string | null;
    readonly home: string;
    readonly alive: boolean;
    readonly ancestry: string | null;
    readonly culturalSeed: string | null;
    readonly localCulture: string | null;
    readonly upbringing: Upbringing;
    readonly polityId: string | null;
    readonly faithId: string | null;
    readonly died: string | null;
  };
  readonly culturalContext: { readonly values: readonly string[]; readonly seedContext: string | null; readonly localInstitutions: readonly string[] };
  readonly household: { readonly family: string; readonly kind: string; readonly housing: string; readonly homeId: string | null; readonly members: readonly string[] } | null;
  readonly relationships: readonly StoryTie[];
  readonly journeys: readonly { readonly kind: string; readonly date: string; readonly summary: string }[];
  readonly work: {
    readonly role: Person['role'];
    readonly profession: string | null;
    readonly workplace: string | null;
    readonly caravanMaster: { readonly reputation: number; readonly trips: number; readonly purse: number; readonly owns: number } | null;
  };
  readonly circumstances: { readonly townUnemployment: number; readonly foodSecurity: number; readonly foodAffordability: number; readonly idleMonths: number };
  readonly milestones: readonly StoryEvent[];
  readonly settlementHistory: readonly { readonly id: string; readonly date: string; readonly summary: string; readonly kind: string }[];
  readonly places: readonly string[];
  /** What they think of the player; null for a stranger. */
  readonly traveller: (Regard & { readonly firstMet?: string; readonly ago?: string }) | null;
  readonly knowledge: readonly { readonly event: string; readonly learned: string; readonly how: Knowledge['how']; readonly confidence: number; readonly wouldTell: boolean }[];
  readonly personality: Personality & Partial<Profile>;
  readonly outlook: Outlook;
  readonly hooks: readonly Hook[];
}

export function tierOf(p: Person, config: Settings): Tier {
  if (p.traderId || p.timeline.length >= config.majorFromTimeline) return 'major';
  return p.role === 'child' || p.timeline.length < 3 ? 'basic' : 'standard';
}

/** Tells of the people of one state. Make a new one when the state changes. */
export class Storyteller {
  private readonly people: ReadonlyMap<string, Person>;
  private readonly towns: ReadonlyMap<string, SettlementState>;
  private readonly households: ReadonlyMap<string, NamedHousehold>;
  private readonly members: ReadonlyMap<string, readonly Person[]>;
  private readonly ties: Ties;
  private readonly rules: Rules;
  private readonly met: ReadonlyMap<string, number>;
  private readonly blame: ReadonlyMap<string, ReadonlySet<string>>;

  /** `placeName`: the name of any town of the map, also outside the scenario. */
  public constructor(
    private readonly state: ScenarioState,
    private readonly archive: HistoryArchive,
    rules: Rules,
    private readonly placeName: (settlementId: string) => string | null
  ) {
    const { cast } = state;
    this.rules = readyRules(rules);
    this.people = indexBy(cast.people, (p) => p.id);
    this.towns = indexBy(state.settlements, (s) => s.settlementId);
    this.households = indexBy(cast.households, (h) => h.id);
    this.members = groupBy(cast.people.filter((p) => p.alive), (p) => p.householdId);
    this.ties = new Ties(cast.relationships, cast.relSeq);
    this.met = new Map(archive.query({ kinds: [MET] }).flatMap((e) => e.participants.map((p) => [p.personId, e.day] as const)));
    this.blame = new Map(archive.query({ kinds: [BLAMED] }).map((e) => [String(e.facts.victim), new Set(e.participants.map((p) => p.personId))]));
  }

  public label(day: number): string {
    return dateFor(day, this.state.startYear, this.rules.simulation.calendar).label;
  }

  private place(id: string): string {
    return this.placeName(id) ?? this.state.cast.places[id] ?? id;
  }

  private event(e: HistoryEvent, person: string): StoryEvent {
    return {
      id: e.id, day: e.day, date: this.label(e.day), precision: e.datePrecision, kind: e.kind, category: e.category, summary: e.summary, source: e.source,
      importance: e.importance, role: e.participants.find((p) => p.personId === person)?.role ?? null, causedBy: e.causedBy
    };
  }

  public life(id: string): StoryEvent[] {
    return this.archive.query({ person: id }).map((e) => this.event(e, id));
  }

  /** People are tied to where they work as well; one that has closed is known by its kind alone. */
  private workplace(id: string): string {
    for (const town of this.towns.values()) {
      const found = town.society.businesses.find((b) => b.id === id);
      if (found) return found.name;
    }
    const kind = id.startsWith('business:') ? id.split(':')[3] : undefined;
    return kind ? `A ${kind.replaceAll('-', ' ')} that has closed` : id;
  }

  private relationships(id: string): StoryTie[] {
    return sortBy(this.ties.of(id, undefined, { ended: true }), (t) => t.since).map((t) => {
      const other = otherEnd(t, id);
      const person = this.people.get(other);
      return {
        kind: t.kind, direction: t.a === id ? 'from' : 'to', with: other, name: person ? `${person.name} ${person.family}` : this.workplace(other), alive: Boolean(person?.alive),
        since: this.label(t.since), until: t.until === null ? null : this.label(t.until), trust: t.trust, origin: t.origin
      };
    });
  }

  private traveller(p: Person): PersonContext['traveller'] {
    const today = this.state.date.day;
    const view = regardOf(p, this.people, this.ties, this.met, this.blame, today);
    const since = this.met.get(p.id);
    return view && since !== undefined ? { ...view, firstMet: this.label(since), ago: ago(today - since, this.rules.simulation.calendar) } : view;
  }

  public hooks(p: Person): Hook[] {
    const { cast, trade, date } = this.state;
    return hooksOf(p, cast, trade, this.towns.get(p.settlementId) as SettlementState, date.day, this.rules.simulation.people, this.ties, this.people);
  }

  public mood(p: Person): Outlook['mood'] {
    return outlookOf(p, this.state.trade, this.state.date.day, this.hooks(p), this.ties).mood;
  }

  public of(id: string): PersonContext {
    const { state, rules } = this;
    const p = this.people.get(id) as Person;
    const { day } = state.date;
    const town = this.towns.get(p.settlementId) as SettlementState;
    const config = rules.simulation.people.biography;
    const tier = tierOf(p, config);
    const targets = config.tiers[tier];
    const household = this.households.get(p.householdId);
    const own = this.archive.query({ person: id });
    const arrived = own.filter((e) => (e.kind === 'moved' || e.kind === 'promoted') && e.settlementId === p.settlementId).map((e) => e.day);
    const townHistory = this.archive
      .query({ entity: p.settlementId, minImportance: 4, fromDay: Math.max(arrived.length > 0 ? Math.min(...arrived) : p.birthDay, 0), newestFirst: true, limit: 40 })
      .filter((e) => (e.visibility === 'settlement' || e.visibility === 'public') && !e.participants.some((x) => x.personId === id));
    const trader = p.traderId ? state.trade.traders.find((t) => t.id === p.traderId) : undefined;
    const hooks = this.hooks(p);
    const sources = indexBy(p.knowledge, (k) => k.eventId);
    const from = own.filter((e) => e.kind === 'moved').map((e) => e.facts.from).filter((x): x is string => typeof x === 'string' && x !== '');
    const places = unique([p.birthplaceId, p.settlementId, ...Object.keys(p.visited), ...from].filter((x): x is string => Boolean(x)));
    const { cultures = {}, profiles = {}, ancestries = {} } = rules.peoples;
    const culture: Settings = cultures[p.identity.cultureId ?? ''] ?? {};
    const seed: Settings = cultures[p.identity.cultureSeedId ?? ''] ?? {};
    const local = profileKey(town.identity) ?? '';
    const discretion = preferences(p.identity, p.upbringing, town.identity, profiles).discretion ?? 0;
    const institutions = new Set(town.infrastructure.map((x) => x.institutionId));
    const jobs = town.society.employment;
    return {
      personId: id,
      tier,
      targets,
      asOf: state.date.label,
      identity: {
        name: `${p.name} ${p.family}`,
        sex: p.sex,
        age: p.alive ? ageOf(p, day, rules.simulation.people) : null,
        born: this.label(p.birthDay),
        birthplace: this.place(p.birthplaceId || p.settlementId),
        culture: culture.displayName ?? null,
        home: town.name,
        alive: p.alive,
        ancestry: p.identity.ancestryId === 'unspecified' ? null : ancestries[p.identity.ancestryId]?.label ?? null,
        culturalSeed: seed.displayName ?? null,
        localCulture: cultures[local]?.displayName ?? null,
        upbringing: p.upbringing,
        polityId: p.identity.polityId,
        faithId: p.identity.faithId,
        died: p.deathDay === null ? null : this.label(p.deathDay)
      },
      culturalContext: {
        values: culture.values ?? [],
        seedContext: seed.rule ?? null,
        localInstitutions: (profiles[local]?.institutions ?? []).filter((x: Settings) => institutions.has(x.id)).map((x: Settings) => x.label)
      },
      household: household ? {
        family: household.family,
        kind: household.kind,
        housing: household.housing,
        homeId: household.homeId,
        members: (this.members.get(household.id) ?? []).filter((x) => x.id !== id).map((x) => `${x.name} ${x.family}`)
      } : null,
      relationships: this.relationships(id),
      journeys: own.filter((e) => e.category === 'travel' && e.source === 'simulation').slice(-12).map((e) => ({ kind: e.kind, date: this.label(e.day), summary: e.summary })),
      work: {
        role: p.role,
        profession: p.profession,
        workplace: town.society.businesses.find((b) => b.id === p.businessId)?.name ?? null,
        caravanMaster: trader ? { reputation: trader.scorecard.reputation, trips: trader.scorecard.trips, purse: trader.purse, owns: trader.owns.length } : null
      },
      circumstances: {
        townUnemployment: round(jobs.unemployed / Math.max(1, jobs.labourSupply), 3),
        foodSecurity: town.economy.food.security,
        foodAffordability: town.economy.finances.foodAccess,
        idleMonths: p.idleMonths
      },
      milestones: sortBy(sortBy(own, (e) => [-e.importance, e.day]).slice(0, targets.milestones[1]), (e) => e.day).map((e) => this.event(e, id)),
      settlementHistory: townHistory.slice(0, config.settlementHistory).map((e) => ({ id: e.id, date: this.label(e.day), summary: e.summary, kind: e.kind })),
      places: sorted(unique(places.map((x) => this.place(x)))),
      traveller: this.traveller(p),
      knowledge: this.archive.many(p.knowledge.slice(-10).map((k) => k.eventId)).map((e) => {
        const k = sources.get(e.id) as Knowledge;
        return {
          event: e.summary, learned: this.label(k.learnedDay), how: k.how, confidence: k.confidence,
          wouldTell: p.personality.honesty > 0.4 + discretion * 0.35 || e.visibility === 'public' || (!discretion && e.visibility === 'settlement')
        };
      }),
      personality: { ...p.personality, ...p.profile },
      outlook: outlookOf(p, state.trade, day, hooks, this.ties),
      hooks
    };
  }
}
