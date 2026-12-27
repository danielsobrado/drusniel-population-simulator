/** What a change among the named people works on: the cast taken apart, to be put together again at the end. */
import { indexBy } from '../numeric/collections';
import type { Cast, Incident, LifeEvent, NamedHousehold, Person, ScenarioState, SettlementState, Trade, Trader } from '../simulation/types';
import type { Rules, Settings } from '../world/types';
import { Homes } from './homes';
import { Ties } from './relationships';

export class Month {
  public readonly config: Settings;
  public readonly economy: Settings;
  /** Behaviour that later versions added; none of it for a scenario from before. */
  public readonly realism: Settings;
  public readonly recent: number;
  public readonly people: Map<string, Person>;
  public readonly ties: Ties;
  public readonly homes: Homes;
  public readonly households: NamedHousehold[];
  public readonly budget: Record<string, number>;
  public readonly traders: ReadonlyMap<string, Trader>;
  public readonly incidents: Incident[] = [];
  private readonly seq: Record<string, number>;

  public constructor(public readonly cast: Cast, trade: Trade, public readonly day: number, public readonly seed: number, rules: Rules, public counter = 0) {
    this.config = rules.simulation.people;
    this.economy = rules.economy;
    this.realism = rules.simulation.realism ?? {};
    this.recent = rules.simulation.history.recentEvents;
    this.people = indexBy(cast.people, (p) => p.id);
    this.ties = new Ties(cast.relationships, cast.relSeq);
    this.homes = new Homes(cast.dwellings);
    this.households = [...cast.households];
    this.budget = { ...cast.budget };
    this.traders = indexBy(trade.traders, (t) => t.id);
    this.seq = { ...cast.seq };
  }

  public static of(state: ScenarioState, rules: Rules, counter = 0): Month {
    return new Month(state.cast, state.trade, state.date.day, state.seed, rules, counter);
  }

  public person(id: string): Person {
    return this.people.get(id) as Person;
  }

  public alive(id: string | null | undefined): boolean {
    return Boolean(id && this.people.get(id)?.alive);
  }

  public nextId(town: SettlementState): string {
    this.seq[town.settlementId] = (this.seq[town.settlementId] ?? 0) + 1;
    return `npc:${town.sourceId}:${this.seq[town.settlementId]}`;
  }

  /**
   * Records a change in somebody's life: in their latest events and, unless `emit` is off, as something that happened.
   */
  public note(
    person: Person,
    kind: string,
    text: string,
    { message, related, emit = true }: { message?: string; related?: Partial<Incident>; emit?: boolean } = {},
    change: Partial<Person> = {}
  ): Person {
    if (emit) {
      this.incidents.push({
        kind,
        message: message ?? `${person.name} ${person.family}: ${text}`,
        person: person.id,
        settlementId: person.settlementId,
        ...related
      });
    }
    const updated = { ...person, ...change, events: withLifeEvent(person, { day: this.day, kind, text, eventId: null }, this.recent) };
    this.people.set(person.id, updated);
    return updated;
  }

  /** The cast with everything that changed. */
  public result(change: Partial<Cast> = {}): Cast {
    return {
      ...this.cast,
      people: [...this.people.values()],
      households: this.households,
      dwellings: this.homes.dwellings,
      seq: this.seq,
      relationships: this.ties.items,
      relSeq: this.ties.seq,
      budget: this.budget,
      ...change
    };
  }
}

export const withLifeEvent = (person: Person, event: LifeEvent, keep: number): LifeEvent[] => [...person.events, event].slice(-keep);
