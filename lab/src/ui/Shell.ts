/** Joins the picture, the panels and the clock. */
import type { PlotView, Rumour, SimulationSave } from '@drusniel/population-simulator';
import { DEFAULT_CONFIG, plotting } from '@drusniel/population-simulator';
import { MONTH, YEAR, type Lab } from '../app/Lab';
import { toHash } from '../app/share';
import type { Talk } from '../talk/Talk';
import { WorldMap } from '../map/WorldMap';
import type { Pin, StageOptions, TownStage } from '../scene/TownStage';
import { realmOf } from '../town/dressing';
import { timeStrip } from './charts';
import { count, h, icon, iconButton, segmented, sentence } from './dom';
import { Panels } from './Panels';
import { WorldPanel } from './WorldPanel';

const SPEEDS = [{ id: '0.5', label: 'Slow' }, { id: '1', label: 'Fast' }, { id: '4', label: 'Fastest' }];
const PINS = 14;

/** All that draws towns. Asked for early, so that it loads while the first years are played. */
export const stageCode = () => Promise.all([import('../scene/TownStage'), import('../scene/libraries'), import('../scene/providers/houses'), import('../scene/providers/valleys')]);

export class Shell {
  private readonly element = h('div.app-shell');
  private readonly mapHost = h('div.stage-layer');
  private readonly townHost = h('div.stage-layer');
  private readonly stageTitle = h('div.stage-label');
  private readonly progress = h('p.stage-progress', { role: 'status' });
  private readonly note = h('p.toast', { role: 'alert' });
  private readonly clock = h('section.clock', { 'aria-label': 'Time' });
  private readonly views = h('div.view-switch');
  private readonly rail = h('div.tool-rail');
  private readonly menu = h('div.menu', { hidden: true });
  private readonly map: WorldMap;
  private readonly panels: Panels;
  private readonly world: WorldPanel;
  private stage: TownStage | null = null;
  private failure = '';
  private view: 'town' | 'map' = 'town';
  private rumour: Rumour | null = null;
  private names = false;
  private plots: readonly PlotView[] = [];
  private hidden = 0;

  public constructor(private readonly lab: Lab, host: HTMLElement, options: StageOptions, talk: Talk) {
    const viewport = h('main.viewport', {}, this.mapHost, this.townHost, this.stageTitle, this.rail, this.progress);
    this.element.append(this.topbar(), viewport);
    this.world = new WorldPanel(lab, options, talk);
    this.panels = new Panels(lab, this.element, this.world, talk);
    this.element.append(this.clock, this.note, this.menu);
    host.replaceChildren(this.element);
    this.map = new WorldMap(this.mapHost, (id) => {
      void lab.selectTown(id).then(() => this.panels.show('town'));
    });
    this.wire();
    this.setView('town');
  }

  private wire(): void {
    const { lab, panels } = this;
    lab.on('start', () => {
      this.rumour = null;
      this.map.setWorld(lab.map, lab.world.mapSize, lab.world.settlements);
      this.framed = false;
    });
    lab.on('time', () => void this.passTime());
    lab.on('town', () => void this.enterTown());
    lab.on('play', () => this.drawClock());
    lab.on('busy', () => {
      this.element.classList.toggle('is-busy', lab.busy !== '');
      if (lab.busy) this.progress.textContent = lab.busy;
      else if (!this.building) this.progress.textContent = '';
    });
    lab.on('error', () => this.tell(lab.error));
    panels.news.onRumour = (rumour) => {
      this.rumour = rumour;
      this.drawMap();
      void this.drawPins();
    };
    panels.onChange = () => {
      if (lab.detail?.kind !== 'rumour') this.rumour = null;
      this.drawMap();
      void this.drawPins();
    };
    panels.people.canFind = (id) => lab.town?.people.some((p) => p.id === id && p.alive) ?? false;
    panels.people.onFind = (id) => {
      this.setView('town');
      if (!this.stage?.goTo(id)) this.tell('They are not in the streets now: indoors, on the road, or not among those shown.');
    };
    this.world.onOptions = (next) => {
      localStorage.setItem('population-lab-look', JSON.stringify(next));
      void this.stage?.configure(next, lab.town, this.realm);
    };
    addEventListener('keydown', (event) => {
      if ((event.target as HTMLElement).matches('input, select, textarea, button')) return;
      if (event.key === ' ') {
        event.preventDefault();
        lab.playing ? lab.pause() : lab.play();
      } else if (event.key === 'm') this.setView(this.view === 'map' ? 'town' : 'map');
      else if (event.key === 'Escape') lab.show(null);
    });
    new ResizeObserver(() => this.drawClock()).observe(this.clock);
    document.addEventListener('visibilitychange', () => document.hidden && lab.pause());
  }

  private building = false;
  /** The map needs its size on screen to show the towns, which it has only once it is open. */
  private framed = false;

  private get realm(): string {
    return this.lab.town ? realmOf(this.lab.town.record, DEFAULT_CONFIG) : 'other';
  }

  /** The libraries that draw towns come once the rest can be used. */
  public async loadStage(): Promise<void> {
    this.building = true;
    this.progress.textContent = 'Loading the houses, people, valleys and stones';
    try {
      const [{ TownStage }, { reportLibraries }, { HOUSE_LOOK_LIST }, { VALLEY_STYLES }] = await stageCode();
      this.stage = await TownStage.create(this.townHost, this.world.options, {
        onPerson: (id) => this.lab.show({ kind: 'person', id }),
        onBuilding: ({ id, label, businessId, people }) => this.lab.show({ kind: 'building', id, label, businessId, people }),
        onProgress: (text) => {
          this.progress.textContent = text;
          this.building = text !== '';
          if (!text) void this.drawPins();
        }
      });
      this.world.choices = { looks: HOUSE_LOOK_LIST, styles: VALLEY_STYLES, libraries: reportLibraries(), backend: this.stage.backend };
      this.panels.refreshWorld();
      this.stage.run();
      this.stage.setVisible(this.view === 'town');
      if (this.lab.town) await this.enterTown();
    } catch (error) {
      console.error(error);
      this.building = false;
      this.progress.textContent = '';
      this.failure = 'This browser could not draw the town. The map and all panels still work.';
      this.setView('map');
      this.tell(this.failure);
    }
  }

  private topbar(): HTMLElement {
    const { lab } = this;
    return h('header.topbar', {}, h('h1.brand', {}, 'Drusniel Population Lab'), this.views,
      iconButton('link', 'Copy a link to this simulation', () => void this.share()),
      iconButton('more', 'More', () => (this.menu.hidden = !this.menu.hidden)),
      this.fillMenu(lab));
  }

  private fillMenu(lab: Lab): null {
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true }) as HTMLInputElement;
    file.addEventListener('change', () => {
      const [chosen] = file.files ?? [];
      file.value = '';
      if (chosen) void this.openFile(chosen);
    });
    const item = (name: Parameters<typeof icon>[0], text: string, action: () => void): HTMLElement => h('button.menu-row', { onclick: () => { this.menu.hidden = true; action(); } }, icon(name), text);
    this.menu.append(file,
      item('save', 'Save the simulation', () => void lab.sim.save().then((save) => download(`${save.name}.simulation.json`, save))),
      item('open', 'Open a saved simulation or an Azgaar map', () => file.click()),
      item('town', 'Export people for the game', () => void lab.sim.exportGame().then((all) => download('world-sim-export.json', all))));
    addEventListener('pointerdown', ({ target }) => {
      if (!this.menu.contains(target as Node) && !(target as HTMLElement).closest('.topbar')) this.menu.hidden = true;
    });
    return null;
  }

  private async openFile(file: File): Promise<void> {
    try {
      const data = JSON.parse(await file.text()) as Record<string, unknown>;
      if ('journal' in data && 'state' in data) await this.lab.load(data as unknown as SimulationSave);
      else if (await this.lab.open(data)) {
        const state = [...this.lab.world.states].sort((a, b) => b.settlementCount - a.settlementCount)[0];
        await this.lab.begin({ label: this.lab.world.identity.name, scope: { type: 'state', name: state.name, most: 6 }, seed: 42, days: YEAR, changes: {}, deeds: [] });
      }
    } catch (error) {
      this.tell(`${file.name} could not be opened: ${(error as Error).message}`);
    }
  }

  private async share(): Promise<void> {
    const link = `${location.origin}${location.pathname}${toHash(this.lab.present)}`;
    history.replaceState(null, '', link);
    try {
      await navigator.clipboard.writeText(link);
      this.tell('Link copied. It plays the same years again for whoever opens it.', false);
    } catch {
      this.tell('The link is in the address bar.', false);
    }
  }

  private setView(view: 'town' | 'map'): void {
    this.view = view;
    this.mapHost.hidden = view !== 'map';
    this.townHost.hidden = view !== 'town';
    this.stage?.setVisible(view === 'town');
    this.views.replaceChildren(segmented('View', [{ id: 'town', label: 'Town' }, { id: 'map', label: 'Map' }], view, (id) => (id === 'town' && this.failure ? this.tell(this.failure) : this.setView(id as typeof view))));
    this.rail.replaceChildren(...(view === 'town'
      ? [iconButton('overview', 'See the whole town', () => this.stage?.overview()), iconButton('eye', 'Stand in the plaza', () => this.stage?.atStreet()),
        iconButton('people', 'Show names', () => { this.names = !this.names; this.setView('town'); }, { 'aria-pressed': String(this.names) })]
      : [iconButton('overview', 'See all towns', () => this.map.frame(this.lab.overview)), iconButton('plus', 'Closer', () => this.map.zoom(1.4)), iconButton('minus', 'Farther', () => this.map.zoom(1 / 1.4))]));
    this.drawMap();
    void this.drawPins();
  }

  private drawMap(): void {
    if (!this.framed && this.view === 'map' && this.lab.overview) {
      this.map.frame(this.lab.overview);
      this.framed = true;
    }
    if (this.lab.overview) this.map.update(this.lab.overview, this.lab.town?.town.settlementId ?? null, this.rumour);
  }

  private drawTitle(): void {
    const { town, overview } = this.lab;
    if (!town) return;
    const shown = this.stage?.shown;
    const parts = [`${count(town.town.population)} people, ${town.record.stateName}`];
    if (shown && shown.buildings > 0) parts.push(`Shown: ${count(shown.buildings)} of ${count(shown.counts.buildings)} buildings`);
    const row = overview.towns.find((t) => t.id === town.town.settlementId);
    if (row?.plots) parts.push(row.plots === 1 ? 'Somebody plots here' : `${row.plots} plots under way here`);
    this.stageTitle.replaceChildren(h('button.town-button', { onclick: () => this.panels.show('town') }, h('strong', {}, town.town.name), icon('chevron')), h('div.stage-facts', {}, ...parts.map((p) => h('p', {}, p))));
  }

  private async passTime(): Promise<void> {
    const { lab } = this;
    await this.readPlots();
    this.drawClock();
    this.drawMap();
    if (lab.town) await this.stage?.follow(lab.town, this.meetings());
    this.drawTitle();
    await this.drawPins();
  }

  private async enterTown(): Promise<void> {
    const { lab } = this;
    this.drawMap();
    await this.readPlots();
    this.drawTitle();
    if (!this.stage || !lab.town) return;
    this.building = true;
    const town = lab.town;
    try {
      if (await this.stage.open(town, this.realm)) {
        await this.stage.follow(lab.town ?? town, this.meetings());
        this.drawTitle();
        await this.drawPins();
      }
    } catch (error) {
      console.error(error);
      this.building = false;
      this.progress.textContent = '';
      this.tell(`${town.town.name} could not be drawn: ${(error as Error).message}`);
    }
  }

  private async readPlots(): Promise<void> {
    this.plots = await this.lab.sim.plots();
  }

  /** Where those of a plot come together: at the house of who leads it. */
  private meetings(): Map<string, string> {
    const out = new Map<string, string>();
    const { town } = this.lab;
    for (const { plot, members } of this.plots) {
      if (!plotting(plot) || plot.settlementId !== town?.town.settlementId) continue;
      const leader = members.find((m) => m.role === 'leader') ?? members[0];
      const home = town.people.find((p) => p.id === leader.id)?.homeId;
      if (home) for (const m of members) out.set(m.id, home);
    }
    return out;
  }

  /** What the open panel is about, on people and houses in the picture. */
  private async drawPins(): Promise<void> {
    const { lab, stage } = this;
    if (!stage || !lab.town || this.view !== 'town') return;
    const id = lab.town.town.settlementId;
    const pins = new Map<string, Pin>();
    const add = (pin: Pin): void => {
      if (!pins.has(pin.id)) pins.set(pin.id, pin);
    };
    const { detail } = lab;
    const name = (person: string): string => lab.town?.people.find((p) => p.id === person)?.name ?? '';
    if (detail?.kind === 'person') add({ id: detail.id, text: name(detail.id), tone: 'chosen' });
    if (detail?.kind === 'building') add({ id: detail.id, text: detail.label, tone: 'chosen' });
    const looksAtPlots = this.panels.shownPanel === 'plots';
    for (const { plot, members } of this.plots) {
      if (plot.settlementId !== id || !(detail?.kind === 'plot' ? plot.id === detail.id : looksAtPlots && plotting(plot))) continue;
      if (plot.target.kind !== 'settlement') add({ id: plot.target.id, text: `Target: ${plot.target.name}`, tone: 'plot' });
      for (const m of members) add({ id: m.id, text: `${m.name}${m.role === 'leader' ? ', leads' : ''}`, tone: 'plot' });
    }
    if (this.rumour) for (const p of await lab.sim.hearers(this.rumour.event.id, id)) add({ id: p.id, text: `${p.name} has heard`, tone: 'rumour' });
    if (this.names) for (const p of lab.town.people.filter((x) => x.alive).slice(0, PINS)) add({ id: p.id, text: p.name, tone: 'plain' });
    stage.setPins([...pins.values()].slice(0, PINS + 6));
  }

  private stripFor = 0;

  private drawClock(): void {
    const { lab } = this;
    if (!lab.overview) return;
    const { date } = lab.overview;
    const buttons = h('div.clock-buttons', {},
      h('button.icon-button.is-play', { 'aria-label': lab.playing ? 'Pause' : 'Let time pass', title: lab.playing ? 'Pause' : 'Let time pass', onclick: () => (lab.playing ? lab.pause() : lab.play()) }, icon(lab.playing ? 'pause' : 'play')),
      iconButton('month', 'One month on', () => void lab.step(MONTH)), iconButton('year', 'One year on', () => void lab.step(YEAR)));
    const speed = segmented('Speed', SPEEDS, String(lab.speed), (id) => { lab.speed = Number(id); this.drawClock(); });
    speed.classList.add('speed');
    const headline = lab.headline ? h('button.headline', { onclick: () => lab.headline && lab.show({ kind: 'event', id: lab.headline.id }) }, sentence(lab.headline.summary)) : h('p.headline', {}, 'Let time pass to see what comes of them.');
    const strip = h('div.strip-host');
    this.clock.replaceChildren(buttons, h('div.clock-text', {}, h('strong', {}, date.label), headline), speed, strip);
    this.stripFor += 1;
    const { stripFor } = this;
    void lab.sim.events({ minImportance: 5, fromDay: 1, sources: ['simulation', 'player', 'intervention'], limit: 300, newestFirst: true }).then((events) => {
      if (stripFor !== this.stripFor) return;
      const width = strip.clientWidth;
      if (width > 80) strip.replaceChildren(timeStrip({ day: date.day, startYear: date.year - Math.floor(date.day / YEAR), plots: this.plots, events }, width, { plot: (id) => lab.show({ kind: 'plot', id }), event: (id) => lab.show({ kind: 'event', id }) }));
    });
  }

  private tell(text: string, bad = true): void {
    this.note.textContent = text;
    this.note.dataset.kind = bad ? 'error' : 'info';
    this.note.classList.add('is-visible');
    clearTimeout(this.hidden);
    this.hidden = window.setTimeout(() => this.note.classList.remove('is-visible'), 5000);
  }
}

function download(name: string, data: unknown): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  link.download = name.replaceAll(/[^\w. -]/g, '_');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
