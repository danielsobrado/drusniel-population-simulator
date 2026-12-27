/** What the Lab knows: the simulation in its worker, what is looked at, and what was done. Panels ask it and listen. */
import {
  DEFAULT_CONFIG, type EventView, type HistoryEvent, type Intervention, type Moment, type Overview, type SimulationSave, type TownRecord, type TownView, type WorldView
} from '@drusniel/population-simulator';
import { connectSimulation, type RemoteSimulation } from '@drusniel/population-simulator/worker-client';
import type { LabScene, SceneScope } from './config';
import type { Recipe } from './share';

export const MONTH = 30;
export const YEAR = 360;

/** What the right-hand panel shows in full; none for its list. */
export type Detail =
  | { readonly kind: 'person' | 'plot' | 'event' | 'rumour'; readonly id: string }
  | { readonly kind: 'building'; readonly id: string; readonly label: string; readonly businessId: string | null; readonly people: readonly string[] };

export type LabEvent = 'time' | 'town' | 'detail' | 'moments' | 'busy' | 'play' | 'error' | 'start';

const atPath = (path: string): unknown => path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], DEFAULT_CONFIG.rules);

export class Lab {
  public readonly sim: RemoteSimulation = connectSimulation(new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' }));
  public map: Record<string, unknown> = {};
  public world!: WorldView;
  public overview!: Overview;
  public recipe!: Recipe;
  public town: TownView | null = null;
  public detail: Detail | null = null;
  public moments: readonly Moment[] = [];
  /** The weightiest thing that happened lately. */
  public headline: HistoryEvent | null = null;
  public playing = false;
  /** Months a second. */
  public speed = 0.5;
  public busy = '';
  public error = '';
  private readonly listeners = new Map<LabEvent, Set<() => void>>();
  private readonly records = new Map<string, TownRecord>();
  private timer = 0;
  private queue: Promise<unknown> = Promise.resolve();

  public on(event: LabEvent, listener: () => void): void {
    this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(listener));
  }

  private emit(...events: LabEvent[]): void {
    for (const event of events) this.listeners.get(event)?.forEach((listener) => listener());
  }

  /** One thing after the other, with a word on what is going on, and errors told instead of thrown. */
  private work<T>(text: string, job: () => Promise<T>): Promise<T | null> {
    const run = async (): Promise<T | null> => {
      this.busy = text;
      this.emit('busy');
      try {
        return await job();
      } catch (error) {
        this.pause();
        this.tell((error as Error).message);
        return null;
      } finally {
        this.busy = '';
        this.emit('busy');
      }
    };
    const done = this.queue.then(run);
    this.queue = done;
    return done;
  }

  public tell(message: string): void {
    this.error = message;
    this.emit('error');
  }

  public async open(map: string | Record<string, unknown>): Promise<boolean> {
    const parsed = typeof map === 'string' ? (JSON.parse(map) as Record<string, unknown>) : map;
    const world = await this.work('Reading the map', () => this.sim.loadWorld(parsed));
    if (!world) return false;
    this.map = parsed;
    this.world = world;
    this.records.clear();
    for (const town of world.settlements) this.records.set(town.id, town);
    return true;
  }

  public record(id: string): TownRecord | undefined {
    return this.records.get(id);
  }

  public townName(id: string | null): string {
    return (id && this.records.get(id)?.name) || 'the road';
  }

  private scopeOf(wish: SceneScope): Parameters<RemoteSimulation['create']>[0] {
    if (!('most' in wish)) return { scope: wish };
    const state = this.world.states.find((s) => s.name === wish.name) ?? this.world.states.find((s) => s.settlementCount > 0);
    const towns = this.world.settlements.filter((t) => t.stateId === state?.id).sort((a, b) => b.population - a.population);
    const [first] = towns;
    if (!first) return { scope: { type: 'all' } };
    const near = towns.sort((a, b) => Math.hypot(a.x - first.x, a.y - first.y) - Math.hypot(b.x - first.x, b.y - first.y)).slice(0, wish.most);
    return { scope: { type: 'settlements', settlementIds: near.map((t) => t.id) } };
  }

  public playScene(scene: LabScene): Promise<boolean> {
    return this.begin({ label: scene.label, scope: scene.scope, seed: scene.seed, days: scene.days, changes: scene.changes ?? {}, deeds: [] });
  }

  /** Plays a recipe from its first day. */
  public async begin(recipe: Recipe): Promise<boolean> {
    this.pause();
    const done = await this.work('Playing the years before', async () => {
      const { scope, seed, changes, days, deeds } = recipe;
      let overview = await this.sim.create({ ...this.scopeOf(scope), seed, changes, name: recipe.label });
      for (const { day, spec } of [...deeds, { day: days, spec: null }]) {
        const wait = Math.min(day, days) - overview.date.day;
        if (wait > 0) ({ overview } = await this.sim.step(wait));
        if (spec) ({ overview } = await this.sim.intervene(spec));
      }
      return overview;
    });
    if (!done) return false;
    this.recipe = recipe;
    this.overview = done;
    this.moments = [];
    this.detail = null;
    this.headline = null;
    this.emit('start', 'time', 'detail', 'moments');
    await this.selectTown(recipe.town && done.towns.some((t) => t.id === recipe.town) ? recipe.town : this.startTown());
    return true;
  }

  private startTown(): string {
    const { towns } = this.overview;
    return [...towns].sort((a, b) => b.plots - a.plots || b.named - a.named)[0].id;
  }

  public async load(save: SimulationSave): Promise<void> {
    this.pause();
    const overview = await this.work('Opening the simulation', () => this.sim.load(save));
    if (!overview) return;
    this.overview = overview;
    this.recipe = { label: save.name, scope: save.scope, seed: save.seed, days: overview.date.day, changes: {}, deeds: [] };
    this.moments = [];
    this.detail = null;
    this.emit('start', 'time', 'detail', 'moments');
    await this.selectTown(this.startTown());
  }

  /** The recipe of what is on screen now. */
  public get present(): Recipe {
    return { ...this.recipe, days: this.overview.date.day, ...(this.town && { town: this.town.town.settlementId }) };
  }

  public async step(days: number): Promise<void> {
    const text = days > MONTH ? 'Time passes' : '';
    const result = await this.work(text, () => this.sim.step(days));
    if (!result) return;
    this.overview = result.overview;
    const fresh = result.frames.flatMap((f) => f.events).filter((e) => e.visibility === 'public' || e.visibility === 'settlement');
    const best = fresh.reduce<HistoryEvent | null>((a, e) => (!a || e.importance > a.importance ? e : a), null);
    if (best && best.importance >= 3) this.headline = best;
    await this.refreshTown();
    this.emit('time');
  }

  private async refreshTown(): Promise<void> {
    if (this.town) this.town = await this.sim.town(this.town.town.settlementId);
  }

  public async selectTown(id: string): Promise<void> {
    if (!this.overview.towns.some((t) => t.id === id)) return;
    const town = await this.sim.town(id).catch(() => null);
    if (!town) return;
    this.town = town;
    this.emit('town');
  }

  public show(detail: Detail | null): void {
    this.detail = detail;
    this.emit('detail');
  }

  public play(): void {
    if (this.playing) return;
    this.playing = true;
    this.emit('play');
    const next = async (): Promise<void> => {
      if (!this.playing) return;
      const began = performance.now();
      await this.step(MONTH);
      if (this.playing) this.timer = window.setTimeout(() => void next(), Math.max(0, 1000 / this.speed - (performance.now() - began)));
    };
    void next();
  }

  public pause(): void {
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.timer);
    this.emit('play');
  }

  /** Brings something about, keeping the moment before to compare with. */
  public async intervene(spec: Intervention, label: string): Promise<EventView | null> {
    const result = await this.work('', async () => {
      this.moments = await this.sim.keep(`Before: ${label}`);
      return this.sim.intervene(spec);
    });
    if (!result) return null;
    this.recipe = { ...this.recipe, deeds: [...this.recipe.deeds, { day: this.overview.date.day, spec }] };
    this.overview = result.overview;
    [this.headline = null] = result.events;
    await this.refreshTown();
    this.emit('time', 'moments');
    return result.events[0] ? this.sim.event(result.events[0].id) : null;
  }

  public async keep(): Promise<void> {
    const moments = await this.work('', () => this.sim.keep(this.overview.date.label));
    if (moments) this.moments = moments;
    this.emit('moments');
  }

  public async goBack(index: number): Promise<void> {
    this.pause();
    const overview = await this.work('Going back', () => this.sim.goBack(index));
    if (!overview) return;
    this.overview = overview;
    this.recipe = { ...this.recipe, deeds: this.recipe.deeds.filter((d) => d.day < overview.date.day) };
    this.headline = null;
    this.detail = null;
    await this.refreshTown();
    this.emit('time', 'detail');
  }

  /** A rule as it stands in this simulation. */
  public rule(path: string): number {
    return Number(this.recipe.changes[path] ?? atPath(path));
  }

  public static defaultRule(path: string): number {
    return Number(atPath(path));
  }
}
