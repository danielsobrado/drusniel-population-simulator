/** A simulation and its world behind calls that take and give plain data, so that it can run in a worker. */
import { DEFAULT_CONFIG } from '../config';
import { SimulatorError } from '../errors';
import { exportGame, type GameExport } from '../export/game';
import type { HistoryQuery } from '../history/archive';
import { countBy, groupBy, sortBy } from '../numeric/collections';
import { count, sumOf } from '../numeric/python';
import { ageOf } from '../people/ages';
import { plotting, type Plot } from '../plots/types';
import { compare, type Comparison } from '../simulation/compare';
import type { Intervention } from '../simulation/interventions';
import { readyRules, withSettings } from '../simulation/rules';
import type { Evidence } from '../simulation/reckoning';
import type { Scope } from '../simulation/scope';
import { Simulation, type SimulationSave, type Snapshot } from '../simulation/session';
import type { CalendarDate, Frame, HistoryEvent, HistoryPoint, Journey, Person, Route, SettlementState } from '../simulation/types';
import { underWay } from '../simulation/types';
import type { PersonContext, StoryEvent } from '../story/context';
import { rumoursOf, type Rumour } from '../story/rumours';
import { reply, tell } from '../story/writer';
import { readAzgaarMap } from '../world/azgaar';
import { buildWorld, type WorldModel } from '../world/model';
import type { SimulatorConfig, TownRecord, WorldAudit } from '../world/types';

export interface WorldView {
  readonly identity: WorldAudit['identity'];
  readonly mapSize: WorldAudit['mapSize'];
  readonly year: number | null;
  readonly settlements: readonly TownRecord[];
  readonly states: WorldAudit['states'];
  readonly pilot: readonly string[];
}

export interface CreateOptions {
  /** Kept through saving and loading, for telling scenarios apart. */
  readonly id?: string;
  readonly scope?: Scope;
  readonly seed?: number;
  readonly name?: string;
  /** Rules that differ from the configuration, by path: `{ 'simulation.plots.hatchPerMonth': 0.1 }`. */
  readonly changes?: Readonly<Record<string, unknown>>;
}

export interface TownRow {
  readonly id: string;
  readonly name: string;
  readonly population: number;
  readonly named: number;
  readonly foodSecurity: number;
  readonly unemployment: number;
  readonly treasury: number;
  readonly hazard: string | null;
  readonly plots: number;
  readonly outlaws: number;
}

export interface Overview {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly scope: Scope;
  readonly date: CalendarDate;
  readonly checksum: string;
  readonly population: number;
  readonly inTransit: number;
  readonly named: number;
  readonly births: number;
  readonly deaths: number;
  readonly events: number;
  readonly towns: readonly TownRow[];
  readonly routes: readonly Route[];
  readonly journeys: readonly Journey[];
  readonly caravans: readonly { readonly id: string; readonly fromId: string; readonly toId: string; readonly departDay: number; readonly arriveDay: number; readonly news: number }[];
  readonly points: readonly HistoryPoint[];
}

export interface PersonRow {
  readonly id: string;
  readonly name: string;
  readonly age: number;
  readonly sex: Person['sex'];
  readonly ancestry: string;
  readonly culture: string | null;
  readonly role: Person['role'];
  readonly profession: string | null;
  readonly businessId: string | null;
  readonly householdId: string;
  readonly homeId: string | null;
  readonly settlementId: string;
  readonly alive: boolean;
  readonly away: boolean;
  readonly mood: string;
  readonly stories: number;
}

export interface TownView {
  readonly town: SettlementState;
  readonly record: TownRecord;
  readonly people: readonly PersonRow[];
  readonly prices: Readonly<Record<string, number>>;
  readonly news: readonly HistoryEvent[];
}

export interface PlotView {
  readonly plot: Plot;
  readonly label: string;
  readonly members: readonly { readonly id: string; readonly name: string; readonly role: string; readonly alive: boolean }[];
  readonly witnesses: readonly { readonly id: string; readonly name: string }[];
}

export interface PersonView {
  readonly row: PersonRow;
  readonly context: PersonContext;
  readonly life: readonly StoryEvent[];
  readonly told: { readonly self: string; readonly short: string; readonly detailed: string; readonly style: string; readonly greeting: string };
  readonly plots: readonly PlotView[];
}

export interface EventView {
  readonly event: HistoryEvent;
  readonly date: string;
  readonly people: readonly { readonly id: string; readonly name: string; readonly role: string }[];
  readonly causes: readonly HistoryEvent[];
  readonly consequences: readonly HistoryEvent[];
}

export interface Moment {
  readonly label: string;
  readonly day: number;
}

export class SimulationHost {
  private model: WorldModel | null = null;
  private running: Simulation | null = null;
  private moments: Snapshot[] = [];

  private get world(): WorldModel {
    if (!this.model) throw new SimulatorError('no_world', 'Load a map first');
    return this.model;
  }

  private get sim(): Simulation {
    if (!this.running) throw new SimulatorError('no_simulation', 'Create or load a simulation first');
    return this.running;
  }

  /** `map`: a "Full JSON" export of Azgaar's generator, as text or parsed. */
  public loadWorld(map: string | Record<string, unknown>, options: { mapId?: string; name?: string } = {}, config: SimulatorConfig = DEFAULT_CONFIG): WorldView {
    this.model = buildWorld(readAzgaarMap(map, options), config);
    this.running = null;
    this.moments = [];
    const { audit, pilot } = this.model;
    return {
      identity: audit.identity, mapSize: audit.mapSize, year: audit.sourceSettings.year, settlements: audit.settlements, states: audit.states,
      pilot: pilot?.roles.map((r) => r.settlementId) ?? []
    };
  }

  public create({ changes = {}, ...options }: CreateOptions = {}): Overview {
    this.running = Simulation.create(this.world, { ...options, rules: withSettings(this.world.config.rules, changes) });
    this.moments = [];
    return this.overview();
  }

  public load(save: SimulationSave): Overview {
    this.running = Simulation.load(this.world, save);
    this.moments = [];
    return this.overview();
  }

  public save(): SimulationSave {
    return this.sim.save();
  }

  public step(days = 30): { readonly frames: readonly Frame[]; readonly overview: Overview } {
    const frames = this.sim.step(days);
    return { frames, overview: this.overview() };
  }

  public overview(): Overview {
    const { id, state, history, name, seed, scope, checksum } = this.sim;
    const alive = state.cast.people.filter((p) => p.alive);
    const named = countBy(alive, (p) => p.settlementId);
    const outlaws = countBy(alive.filter((p) => p.role === 'outlaw'), (p) => p.settlementId);
    const plots = countBy((state.plots ?? []).filter(plotting), (p) => p.settlementId);
    const journeys = state.travel.journeys.filter(underWay);
    return {
      id, name, seed, scope, checksum,
      date: state.date,
      population: sumOf(state.settlements, (s) => s.population),
      inTransit: state.history.at(-1)?.inTransit ?? 0,
      named: alive.length,
      births: sumOf(state.settlements, (s) => s.births),
      deaths: sumOf(state.settlements, (s) => s.deaths),
      events: history.all.length,
      towns: state.settlements.map((s) => ({
        id: s.settlementId,
        name: s.name,
        population: s.population,
        named: named.get(s.settlementId) ?? 0,
        foodSecurity: s.economy.food.security,
        unemployment: s.society.employment.unemployed / Math.max(1, s.society.employment.labourSupply),
        treasury: s.economy.treasury,
        hazard: s.climate.hazard,
        plots: plots.get(s.settlementId) ?? 0,
        outlaws: outlaws.get(s.settlementId) ?? 0
      })),
      routes: state.trade.routes,
      journeys,
      caravans: state.trade.caravans.filter((c) => c.arriveDay > state.date.day).map(({ id, fromId, toId, departDay, arriveDay, news }) => ({ id, fromId, toId, departDay, arriveDay, news: news.length })),
      points: state.history
    };
  }

  private rows(people: readonly Person[]): PersonRow[] {
    const { state, stories, rules } = this.sim;
    const config = readyRules(rules).simulation.people;
    const homes = new Map(state.cast.households.map((h) => [h.id, h.homeId]));
    return people.map((p) => ({
      id: p.id,
      name: `${p.name} ${p.family}`,
      age: ageOf(p, p.deathDay ?? state.date.day, config),
      sex: p.sex,
      ancestry: p.identity.ancestryId,
      culture: p.identity.cultureId ?? p.identity.cultureSeedId,
      role: p.role,
      profession: p.profession,
      businessId: p.businessId,
      householdId: p.householdId,
      homeId: homes.get(p.householdId) ?? null,
      settlementId: p.settlementId,
      alive: p.alive,
      away: Boolean(p.journeyId),
      mood: p.alive ? stories.mood(p) : 'dead',
      stories: p.timeline.length
    }));
  }

  /** Everybody with a name, the living first. */
  public people(settlementId?: string): PersonRow[] {
    const { people } = this.sim.state.cast;
    return sortBy(this.rows(settlementId ? people.filter((p) => p.settlementId === settlementId) : people), (r) => [!r.alive, -r.stories, r.id]);
  }

  public town(id: string): TownView {
    const { state, history } = this.sim;
    const town = state.settlements.find((s) => s.settlementId === id);
    const record = this.world.towns.get(id);
    if (!town || !record) throw new SimulatorError('unknown_town', `No town ${id} in this simulation`);
    const market = state.trade.markets.find((m) => m.marketId === town.economy.marketId);
    return {
      town,
      record,
      people: this.people(id),
      prices: Object.fromEntries(Object.entries(market?.goods ?? {}).map(([good, row]) => [good, row.price])),
      news: history.many(state.travel.news[id] ?? []).reverse()
    };
  }

  public person(id: string): PersonView {
    const { state, stories } = this.sim;
    const person = state.cast.people.find((p) => p.id === id);
    if (!person) throw new SimulatorError('unknown_person', `Nobody ${id} in this simulation`);
    const context = stories.of(id);
    return {
      row: this.rows([person])[0],
      context,
      life: stories.life(id),
      told: {
        self: tell('self', context), short: tell('short', context), detailed: tell('detailed', context), style: tell('style', context), greeting: tell('greeting', context)
      },
      plots: (state.plots ?? []).filter((p) => p.members.some((m) => m.personId === id) || p.witnesses.includes(id) || p.target.id === id).map((p) => this.plotView(p))
    };
  }

  /** What somebody answers. */
  public ask(personId: string, said: string): string {
    return reply(said, this.sim.stories.of(personId));
  }

  private plotView(plot: Plot): PlotView {
    const { state, rules } = this.sim;
    const people = new Map(state.cast.people.map((p) => [p.id, p]));
    const name = (id: string): string => (people.has(id) ? `${people.get(id)?.name} ${people.get(id)?.family}` : id);
    return {
      plot,
      label: rules.simulation.plots?.kinds[plot.kind]?.label ?? plot.kind,
      members: plot.members.map((m) => ({ id: m.personId, name: name(m.personId), role: m.role, alive: Boolean(people.get(m.personId)?.alive) })),
      witnesses: plot.witnesses.map((id) => ({ id, name: name(id) }))
    };
  }

  /** Those under way first, then the latest that ended. */
  public plots(): PlotView[] {
    return sortBy(this.sim.state.plots ?? [], (p) => [!plotting(p), -(p.ended ?? p.began), p.id]).map((p) => this.plotView(p));
  }

  public plot(id: string): PlotView & { readonly events: readonly EventView[] } {
    const plot = this.sim.state.plots?.find((p) => p.id === id);
    if (!plot) throw new SimulatorError('unknown_plot', `No plot ${id} in this simulation`);
    return { ...this.plotView(plot), events: this.sim.history.query({ entity: id }).map((e) => this.eventView(e)) };
  }

  public rumours(): Rumour[] {
    return rumoursOf(this.sim);
  }

  /** The living who have heard of an event, in one town or everywhere. */
  public hearers(eventId: string, settlementId?: string): PersonRow[] {
    return this.rows(this.sim.state.cast.people.filter((p) => p.alive && (!settlementId || p.settlementId === settlementId) && p.knowledge.some((k) => k.eventId === eventId)));
  }

  private eventView(event: HistoryEvent): EventView {
    const { state, history, stories } = this.sim;
    const people = new Map(state.cast.people.map((p) => [p.id, p]));
    return {
      event,
      date: stories.label(event.day),
      people: event.participants.map(({ personId, role }) => ({ id: personId, name: `${people.get(personId)?.name} ${people.get(personId)?.family}`, role })),
      causes: history.causesOf(event.id),
      consequences: history.consequences(event.id)
    };
  }

  public events(query: HistoryQuery): EventView[] {
    return this.sim.history.query(query).map((e) => this.eventView(e));
  }

  public event(id: string): EventView {
    const event = this.sim.history.get(id);
    if (!event) throw new SimulatorError('unknown_event', `No event ${id} in this simulation`);
    return this.eventView(event);
  }

  /** How much of each kind happened in each year. */
  public years(): { readonly year: number; readonly kinds: Readonly<Record<string, number>> }[] {
    const { state, history, rules } = this.sim;
    const { daysPerMonth, monthsPerYear } = rules.simulation.calendar;
    const lived = history.all.filter((e) => e.source !== 'generated-prehistory' && e.day >= 0);
    const byYear = groupBy(lived, (e) => state.startYear + Math.floor(Math.max(0, e.day - 1) / (daysPerMonth * monthsPerYear)));
    return sortBy(byYear, ([year]) => year).map(([year, events]) => ({ year, kinds: Object.fromEntries(countBy(events, (e) => e.kind)) }));
  }

  public intervene(spec: Intervention): { readonly events: readonly HistoryEvent[]; readonly overview: Overview } {
    const events = this.sim.intervene(spec);
    return { events, overview: this.overview() };
  }

  /** Gives the roads their camps of named outlaws, and settles what the player has done to people. */
  public outlaws(told: { readonly slain?: readonly string[]; readonly evidence?: readonly Evidence[] } = {}): { readonly events: readonly HistoryEvent[]; readonly overview: Overview } {
    const events = this.sim.outlaws(told);
    return { events, overview: this.overview() };
  }

  /** The camps alone. */
  public foundCamps(): Overview {
    return this.outlaws().overview;
  }

  /** The player has met these people. */
  public meet(personIds: readonly string[]): readonly HistoryEvent[] {
    return this.sim.meet(personIds);
  }

  /** Keeps this moment to come back to or to compare with. */
  public keep(label?: string): Moment[] {
    this.moments.push(this.sim.snapshot(label));
    return this.kept();
  }

  public kept(): Moment[] {
    return this.moments.map(({ label, day }) => ({ label, day }));
  }

  public goBack(index: number): Overview {
    this.sim.restore(this.moments[index]);
    return this.overview();
  }

  /** The present against a kept moment, or against what that moment became without what was changed since. */
  public compareWith(index: number, { sameDay = false } = {}): Comparison {
    const { sim } = this;
    const moment = this.moments[index];
    if (!moment) throw new SimulatorError('invalid_snapshot', 'No such moment');
    const other = sim.fork('comparison');
    other.restore(moment);
    if (sameDay && sim.day > moment.day) other.step(sim.day - moment.day);
    return compare(other.state, sim.state, other.history.all, sim.history.all);
  }

  public exportGame(): GameExport {
    return exportGame(this.sim);
  }

  /** Plays everything again from the start and says whether it came out the same. */
  public verify(): { readonly same: boolean; readonly problems: readonly string[]; readonly events: number } {
    const { sim } = this;
    const again = Simulation.replay(this.world, sim.save());
    const events = sim.history.all;
    const same = again.checksum === sim.checksum && again.history.all.length === events.length && count(events, (e) => again.history.get(e.id)?.summary === e.summary) === events.length;
    return { same, problems: sim.validate(), events: events.length };
  }
}
