/** A scenario that can be stepped, changed, asked about, saved, copied and played again. */
import { SimulatorError } from '../errors';
import { HistoryArchive } from '../history/archive';
import { AVENGER, BLAMED, MET } from '../history/recorder';
import { checkHistory } from '../history/validation';
import { checksum } from '../numeric/canonical';
import { unique } from '../numeric/collections';
import { Storyteller } from '../story/context';
import type { WorldModel } from '../world/model';
import type { Rules } from '../world/types';
import { apply, withPast, type Command } from './commands';
import { baselineState } from './engine';
import type { Intervention } from './interventions';
import { findKin } from './outlaws';
import { findAvengers, findBlame, type Evidence } from './reckoning';
import { freezeRules, readyRules, rulesFingerprint } from './rules';
import { resolveScope, type Scope } from './scope';
import { STATE_SCHEMA_VERSION, type Frame, type HistoryEvent, type ScenarioState } from './types';

export const SAVE_SCHEMA = 'drusniel-population-save';

export interface SimulationOptions {
  /** By default the three towns that show the most between them. */
  readonly scope?: Scope;
  readonly seed?: number;
  readonly id?: string;
  readonly name?: string;
  readonly startYear?: number;
  /** By default those the world was built with; kept with the scenario from then on. */
  readonly rules?: Rules;
}

export interface SimulationSave {
  readonly schema: typeof SAVE_SCHEMA;
  readonly version: number;
  readonly id: string;
  readonly name: string;
  readonly scope: Scope;
  readonly seed: number;
  readonly startYear: number;
  readonly rules: Rules;
  readonly journal: readonly Command[];
  readonly state: ScenarioState;
  readonly events: readonly HistoryEvent[];
}

/** A moment to come back to. States never change, so it costs next to nothing. */
export interface Snapshot {
  readonly label: string;
  readonly day: number;
  readonly state: ScenarioState;
  readonly journal: readonly Command[];
  readonly events: readonly HistoryEvent[];
}

type Identity = Pick<SimulationSave, 'id' | 'name' | 'scope' | 'seed' | 'startYear' | 'rules'>;

export class Simulation {
  private archive: HistoryArchive;
  private readonly ready: Rules;
  private teller: { readonly state: ScenarioState; readonly of: Storyteller } | null = null;

  private constructor(
    public readonly world: WorldModel,
    private readonly identity: Identity,
    private current: ScenarioState,
    events: readonly HistoryEvent[],
    private commands: readonly Command[]
  ) {
    this.archive = new HistoryArchive(events);
    this.ready = readyRules(identity.rules);
  }

  public static create(world: WorldModel, options: SimulationOptions = {}): Simulation {
    const scope = options.scope ?? { type: 'pilot' };
    const rules = freezeRules(options.rules ?? world.config.rules);
    const id = options.id ?? 'scenario';
    const seed = options.seed ?? 1;
    const baseline = baselineState(world, { scenarioId: id, settlementIds: resolveScope(world, scope), seed, startYear: options.startYear, rules });
    const { state, events } = withPast(baseline, readyRules(rules));
    return new Simulation(world, { id, name: options.name ?? id, scope, seed, startYear: state.startYear, rules }, state, events, []);
  }

  public static load(world: WorldModel, save: SimulationSave): Simulation {
    if (save?.schema !== SAVE_SCHEMA) throw new SimulatorError('invalid_save', 'This is not a saved simulation');
    if (save.version !== STATE_SCHEMA_VERSION) throw new SimulatorError('invalid_save', `This was saved by version ${save.version} of the state; this library reads ${STATE_SCHEMA_VERSION}`);
    if (save.state.world.sourceFingerprint !== world.audit.identity.sourceFingerprint) throw new SimulatorError('invalid_save', 'This was saved from another map');
    const { id, name, scope, seed, startYear, rules } = save;
    return new Simulation(world, { id, name, scope, seed, startYear, rules }, save.state, save.events, save.journal);
  }

  /** Plays a saved scenario again from its beginning. */
  public static replay(world: WorldModel, save: Pick<SimulationSave, 'scope' | 'seed' | 'id' | 'name' | 'startYear' | 'rules' | 'journal'>): Simulation {
    const again = Simulation.create(world, save);
    for (const command of save.journal) again.run(command);
    return again;
  }

  public get id(): string { return this.identity.id; }
  public get name(): string { return this.identity.name; }
  public get seed(): number { return this.identity.seed; }
  public get scope(): Scope { return this.identity.scope; }
  /** The rules it runs under, frozen at its start. */
  public get rules(): Rules { return this.identity.rules; }
  public get rulesFingerprint(): string { return rulesFingerprint(this.identity.rules); }
  public get state(): ScenarioState { return this.current; }
  public get day(): number { return this.current.date.day; }
  public get history(): HistoryArchive { return this.archive; }
  public get journal(): readonly Command[] { return this.commands; }
  /** The same for the same scenario on any machine. */
  public get checksum(): string { return checksum(this.current); }

  private run(command: Command): { readonly events: readonly HistoryEvent[]; readonly frames: readonly Frame[] } {
    const { state, events, frames } = apply(this.current, command, this.ready);
    if (state === this.current) return { events, frames };
    this.current = state;
    this.archive.append(events);
    const last = this.commands.at(-1);
    this.commands = command.op === 'advance' && last?.op === 'advance'
      ? [...this.commands.slice(0, -1), { op: 'advance', days: last.days + command.days }]
      : [...this.commands, command];
    return { events, frames };
  }

  /** Moves on by whole days; a month has 30. */
  public step(days = 30): readonly Frame[] {
    if (!Number.isInteger(days) || days < 1) throw new SimulatorError('invalid_step', 'A step is a whole number of days, one or more');
    return this.run({ op: 'advance', days }).frames;
  }

  public intervene(spec: Intervention): readonly HistoryEvent[] {
    return this.run({ op: 'intervene', spec }).events;
  }

  private seen(kind: string): Set<string> {
    return new Set(this.archive.query({ kinds: [kind] }).flatMap((e) => e.participants.map((p) => p.personId)));
  }

  /** The player has met these people. Whoever they met before is passed over. */
  public meet(personIds: readonly string[]): readonly HistoryEvent[] {
    const known = this.seen(MET);
    const people = unique(personIds).filter((id) => !known.has(id));
    return people.length > 0 ? this.run({ op: 'met', people }).events : [];
  }

  /**
   * Gives the roads their camps of named outlaws and settles what the player has done to them: the dead are buried,
   * whoever could have seen it is asked, and relatives who know make up their minds.
   */
  public outlaws({ slain = [], evidence = [] }: { slain?: readonly string[]; evidence?: readonly Evidence[] } = {}): readonly HistoryEvent[] {
    const events = [...this.run({ op: 'camps' }).events];
    const orphans = new Set(this.archive.query({ kinds: ['lost-parent'] }).flatMap((e) => e.participants.map((p) => `${p.personId}|${e.facts.relation}`)));
    const links = findKin(this.current, this.ready, orphans);
    if (links.length > 0) this.run({ op: 'kin', links });
    const living = new Set(this.current.cast.people.filter((p) => p.alive).map((p) => p.id));
    if (slain.length > 0) events.push(...this.run({ op: 'slain', people: slain }).events);
    const dead = new Set(this.current.cast.people.filter((p) => !p.alive && living.has(p.id)).map((p) => p.id));
    const found = new Map(evidence.filter((e) => dead.has(e.person)).map((e) => [e.person, e]));
    const cases = findBlame(this.current, found.values(), this.seen(MET), this.ready);
    if (cases.length > 0) events.push(...this.run({ op: 'blamed', cases }).events);
    const sworn = findAvengers(this.current, this.archive.query({ kinds: [BLAMED] }), this.seen(AVENGER), this.ready);
    if (sworn.length > 0) events.push(...this.run({ op: 'avenge', sworn }).events);
    return events;
  }

  /** Tells of the people as they are now. */
  public get stories(): Storyteller {
    if (this.teller?.state !== this.current) {
      const place = (id: string): string | null => this.world.towns.get(id)?.name ?? null;
      this.teller = { state: this.current, of: new Storyteller(this.current, this.archive, this.ready, place) };
    }
    return this.teller.of;
  }

  public snapshot(label = this.current.date.label): Snapshot {
    return { label, day: this.day, state: this.current, journal: this.commands, events: this.archive.all.slice() };
  }

  /** Goes back to a moment of this same scenario. */
  public restore(snapshot: Snapshot): void {
    if (snapshot.state.scenarioId !== this.id) throw new SimulatorError('invalid_snapshot', 'This moment belongs to another scenario');
    this.current = snapshot.state;
    this.commands = snapshot.journal;
    this.archive = new HistoryArchive(snapshot.events);
    this.teller = null;
  }

  /** Another scenario with the same past, to see what else could happen. */
  public fork(name = `${this.name} (copy)`): Simulation {
    return new Simulation(this.world, { ...this.identity, name }, this.current, this.archive.all, this.commands);
  }

  public save(): SimulationSave {
    return { schema: SAVE_SCHEMA, version: STATE_SCHEMA_VERSION, ...this.identity, journal: this.commands, state: this.current, events: this.archive.all };
  }

  /** What in the history cannot be; nothing, unless there is a fault. */
  public validate(): string[] {
    return checkHistory(this.archive.all, this.current);
  }
}
