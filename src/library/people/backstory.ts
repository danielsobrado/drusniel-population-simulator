/**
 * A past for everybody who enters the record already grown, built from what the record holds: birth, home, trade,
 * marriage. It is marked `generated-prehistory`, with a date no surer than its year.
 */
import { onTimelines, record, withOrigins } from '../history/recorder';
import { indexBy, sortBy } from '../numeric/collections';
import { Random } from '../numeric/random';
import type { Business, Cast, HistoryEvent, Incident, NamedHousehold, Participant, Person, SettlementState } from '../simulation/types';
import type { Rules, Settings } from '../world/types';
import { otherEnd, Ties } from './relationships';

interface Known {
  readonly people: ReadonlyMap<string, Person>;
  readonly households: ReadonlyMap<string, NamedHousehold>;
  readonly ties: Ties;
  readonly places: Readonly<Record<string, string>>;
  readonly businesses: ReadonlyMap<string, Business>;
  readonly towns: ReadonlySet<string>;
  readonly now: number;
  readonly config: Settings;
  /** Marriages already told, by their tie. */
  readonly told: Set<string>;
}

const yearIn = (random: Random, low: number, high: number): number => (high >= low ? random.int(low, high) : low);

class Past {
  public readonly out: (Incident & { day: number })[] = [];
  private readonly random: Random;
  private readonly year: number;
  private readonly who: string;
  private readonly home: string;
  private readonly age: number;

  public constructor(private readonly p: Person, private readonly known: Known, seed: number) {
    this.random = new Random(`${seed}:backstory:${p.id}`);
    this.year = known.config.daysPerYear;
    this.who = `${p.name} ${p.family}`;
    this.home = p.birthplaceId || p.settlementId;
    this.age = Math.floor((known.now - p.birthDay) / this.year);
  }

  private add(kind: string, day: number, message: string, more: Partial<Incident> = {}): void {
    this.out.push({
      kind,
      message,
      precision: 'approximate',
      source: 'generated-prehistory',
      participants: [{ personId: this.p.id, role: 'subject' }],
      ...more,
      day: Math.max(this.p.birthDay, Math.min(day, this.known.now))
    });
  }

  private person(id: string): Person {
    return this.known.people.get(id) as Person;
  }

  public born(): void {
    const { p, home, known } = this;
    const place = known.places[home] ?? 'an unrecorded place';
    this.add('born', p.birthDay, `${this.who} was born in ${place}`, {
      precision: 'year',
      settlementId: known.towns.has(home) || home === p.settlementId ? home : null,
      locationId: home,
      participants: [
        { personId: p.id, role: 'newborn' },
        ...known.ties.parents(p.id).map((x) => ({ personId: x, role: this.person(x).sex === 'female' ? 'mother' : 'father' }))
      ],
      ties: known.ties.of(p.id, 'parent', { ended: true }).filter((t) => t.b === p.id && t.origin === 'generated').map((t) => t.id)
    });
    if (this.age >= 25) return;
    const kind = (known.households.get(p.householdId)?.kind ?? 'single').replaceAll('-', ' ');
    this.add('upbringing', p.birthDay + 5 * this.year, `${this.who} grew up in a ${kind} household in ${place}`, { facts: { household: kind }, householdId: p.householdId });
  }

  /** Learning a trade and moving to town, in an order that fits. */
  public firstSteps(): void {
    const { p, known, random, year } = this;
    const { ties, config: c, now, places } = known;
    const job = ties.of(p.id, 'employer').find((t) => t.b === p.id);
    const [marriage] = ties.of(p.id, 'spouse', { ended: true });
    const anchors = [job?.since, marriage?.since, ...ties.children(p.id).map((x) => this.person(x).birthDay)].filter((d) => d !== undefined);
    const settled = anchors.length > 0 ? Math.min(...anchors) : now;
    const trade = p.role === 'worker' ? p.profession : p.role === 'trader' ? 'caravan' : null;
    if (trade && (c.apprenticeTrades.includes(trade) || p.role === 'trader')) {
      let start = p.birthDay + yearIn(random, c.apprenticeFromAge, c.apprenticeFromAge + 2) * year;
      const mentor = ties.of(p.id, 'mentor').find((t) => t.b === p.id);
      if (mentor) start = mentor.since;
      if (start < now) {
        const participants: Participant[] = [{ personId: p.id, role: 'apprentice' }, ...(mentor ? [{ personId: mentor.a, role: 'mentor' }] : [])];
        const learned = trade === 'caravan' ? 'was apprenticed to a caravan master' : `was apprenticed as a ${trade}`;
        this.add('apprenticeship-started', start, `${this.who} ${learned}`, { participants, facts: { trade }, ties: mentor ? [mentor.id] : [] });
        const finished = start + c.apprenticeYears * year;
        if (finished < now) this.add('apprenticeship-completed', finished, `${this.who} finished their apprenticeship`, { participants, facts: { trade } });
      }
    }
    if (p.birthplaceId && p.birthplaceId !== p.settlementId) {
      const low = p.birthDay + c.moveAge[0] * year;
      const high = Math.min(p.birthDay + c.moveAge[1] * year, settled - 30);
      const withFamily = high < low;
      const day = withFamily ? p.birthDay + yearIn(random, 2, 12) * year : random.int(low, high);
      this.add('moved', Math.min(day, settled - 30), `${this.who} ${withFamily ? 'moved with their family' : 'moved'} from ${places[p.birthplaceId] ?? 'elsewhere'} to ${places[p.settlementId] ?? 'town'}`, {
        settlementId: p.settlementId,
        relatedEntities: [p.birthplaceId],
        facts: { from: p.birthplaceId, to: p.settlementId, withFamily }
      });
    }
  }

  public workingLife(): void {
    const { p, known, random, year } = this;
    const { settlementId } = p;
    const job = known.ties.of(p.id, 'employer').find((t) => t.b === p.id && t.origin === 'generated');
    const b = job && known.businesses.get(job.a);
    if (b) {
      this.add('hired', job.since, `${this.who} began working as ${b.profession} at ${b.name}`, {
        precision: 'year', businessId: b.id, settlementId, ties: [job.id], facts: { profession: b.profession }
      });
    }
    if (p.role === 'trader') {
      const since = Math.max(p.birthDay + 22 * year, known.now - yearIn(random, 1, 10) * year);
      this.add('trader', since, `${this.who} became a caravan master of ${known.places[settlementId] ?? 'their town'}`, { settlementId, relatedEntities: p.traderId ? [p.traderId] : [] });
    }
    if (p.role === 'retired' && this.age >= 60) this.add('retired', p.birthDay + yearIn(random, 60, this.age) * year, `${this.who} stopped working`, { settlementId });
  }

  public family(): void {
    const { p, known, random } = this;
    for (const tie of known.ties.of(p.id, 'spouse', { ended: true })) {
      if (tie.origin !== 'generated' || known.told.has(tie.id)) continue;
      known.told.add(tie.id);
      const other = this.person(otherEnd(tie, p.id));
      this.add('married', tie.since, `${this.who} married ${other.name} ${other.family}`, {
        precision: 'year',
        settlementId: p.settlementId,
        participants: [{ personId: p.id, role: 'spouse' }, { personId: other.id, role: 'spouse' }],
        ties: [tie.id]
      });
    }
    if (this.age >= known.config.lostParentFromAge && known.ties.parents(p.id).length === 0 && random.random() < this.age / 100) {
      const relation = random.choice(['mother', 'father']);
      this.add('lost-parent', p.birthDay + yearIn(random, 20, this.age) * this.year, `${this.who} lost their ${relation}`, {
        participants: [{ personId: p.id, role: 'child' }], facts: { relation }
      });
    }
  }
}

/** Gives a past to everybody who lacks one. The events are numbered from `seq`. */
export function withBackstory(cast: Cast, seq: number, now: number, towns: readonly SettlementState[], rules: Rules, seed: number): { cast: Cast; events: HistoryEvent[] } {
  if (cast.people.every((p) => p.backstory || !p.alive)) return { cast, events: [] };
  const { people: config, history } = rules.simulation;
  const businesses = new Map(towns.flatMap((s) => s.society.businesses.map((b) => [b.id, b] as const)));
  const known: Known = {
    people: indexBy(cast.people, (p) => p.id),
    households: indexBy(cast.households, (h) => h.id),
    ties: new Ties(cast.relationships, cast.relSeq),
    places: { ...cast.places, ...Object.fromEntries(towns.map((s) => [s.settlementId, s.name])) },
    businesses,
    towns: new Set([...businesses.values()].map((b) => b.settlementId)),
    now,
    config,
    told: new Set()
  };
  const incidents: (Incident & { day: number })[] = [];
  const people = cast.people.map((p) => {
    if (p.backstory || !p.alive) return p;
    // Whoever was born on the record has no past to reconstruct.
    if (p.birthDay < 0 && p.birthDay < now - 30) {
      const past = new Past(p, known, seed);
      past.born();
      past.firstSteps();
      past.workingLife();
      past.family();
      incidents.push(...sortBy(past.out, (i) => i.day));
    }
    return { ...p, backstory: true };
  });
  const events = incidents.map((incident, n) => record(incident, seq + n, incident.day, history));
  return { cast: withOrigins(onTimelines({ ...cast, people }, events, history.timelineMinImportance), incidents, events), events };
}
