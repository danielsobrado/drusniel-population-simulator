/** The sheets beside the town, or over it on a phone, and which of them is open. */
import type { Lab } from '../app/Lab';
import type { Talk } from '../talk/Talk';
import { h, icon, iconButton, type IconName } from './dom';
import { NewsPanel } from './NewsPanel';
import { PeoplePanel } from './PeoplePanel';
import { PlotsPanel } from './PlotsPanel';
import { Sheet } from './Sheet';
import { TownPanel } from './TownPanel';
import type { WorldPanel } from './WorldPanel';

export interface Panel {
  /** Its content for now. `refresh` draws it again. */
  render(refresh: () => void): Promise<HTMLElement[]>;
}

export type PanelId = 'world' | 'news' | 'plots' | 'people' | 'town';

const TABS: readonly { readonly id: PanelId; readonly label: string; readonly icon: IconName }[] = [
  { id: 'world', label: 'World', icon: 'scenes' }, { id: 'news', label: 'News', icon: 'news' }, { id: 'plots', label: 'Plots', icon: 'plots' },
  { id: 'people', label: 'People', icon: 'people' }, { id: 'town', label: 'Town', icon: 'town' }
];
const HOME: Readonly<Record<string, PanelId>> = { person: 'people', plot: 'plots', event: 'news', rumour: 'news', building: 'town' };
const COMPACT = matchMedia('(max-width: 1023px), (max-height: 499px)');

export class Panels {
  public readonly news: NewsPanel;
  public readonly plots: PlotsPanel;
  public readonly people: PeoplePanel;
  public readonly town: TownPanel;
  public readonly tabs = h('nav.tabs', { 'aria-label': 'Panels' });
  private readonly worldBody = h('div.panel');
  private readonly body = h('div.panel');
  private readonly worldSheet = h('aside.sheet.world-sheet', { 'aria-label': 'World' }, h('div.sheet-handle'), this.worldBody);
  private readonly sheet = h('aside.sheet.detail-sheet', { 'aria-label': 'Details' }, h('div.sheet-handle'), this.body);
  /** Of the right-hand sheet. */
  private current: Exclude<PanelId, 'world'> = 'news';
  private open: PanelId | null = null;
  private trail: NonNullable<Lab['detail']>[] = [];
  private drawing = 0;
  public onChange: () => void = () => undefined;

  public constructor(private readonly lab: Lab, private readonly shell: HTMLElement, public readonly world: WorldPanel, private readonly talk: Talk) {
    this.news = new NewsPanel(lab);
    this.plots = new PlotsPanel(lab);
    this.people = new PeoplePanel(lab, talk);
    this.town = new TownPanel(lab);
    shell.append(this.worldSheet, this.sheet, this.tabs);
    new Sheet(shell, shell.querySelectorAll<HTMLElement>('.sheet-handle'), () => this.toggle(null));
    this.tabs.append(...TABS.map((t) => h('button.tab', { 'data-panel': t.id, onclick: () => this.choose(t.id) }, icon(t.icon), h('span', {}, t.label))));
    COMPACT.addEventListener('change', () => this.toggle(null));
    lab.on('time', () => this.refresh());
    lab.on('town', () => this.refresh());
    lab.on('moments', () => this.refreshWorld());
    lab.on('start', () => this.refreshWorld());
    lab.on('detail', () => this.follow());
    talk.store.subscribe(() => this.refreshWorld());
    this.mark();
  }

  public get shownPanel(): PanelId {
    return this.current;
  }

  private choose(id: PanelId): void {
    if (COMPACT.matches && this.open === id && !this.lab.detail) {
      this.toggle(null);
      return;
    }
    if (id !== 'world') {
      this.current = id;
      this.trail = [];
      this.lab.detail = null;
      this.talk.end();
      this.refresh();
      this.onChange();
    }
    this.toggle(id);
  }

  public show(id: PanelId): void {
    if (id !== 'world') {
      this.current = id;
      this.refresh();
    }
    if (COMPACT.matches) this.toggle(id);
    this.mark();
  }

  private toggle(id: PanelId | null): void {
    this.open = COMPACT.matches ? id : null;
    if (this.open) this.shell.dataset.open = this.open === 'world' ? 'world' : 'detail';
    else delete this.shell.dataset.open;
    this.mark();
  }

  private mark(): void {
    const on = COMPACT.matches ? this.open : this.current;
    for (const tab of this.tabs.children) tab.setAttribute('aria-pressed', String((tab as HTMLElement).dataset.panel === on));
  }

  /** Another person, plot or event was asked for. */
  private follow(): void {
    const { detail } = this.lab;
    if (detail) {
      if (JSON.stringify(this.trail.at(-1)) !== JSON.stringify(detail)) this.trail.push(detail);
      if (this.trail.length === 1) this.current = HOME[detail.kind] as typeof this.current;
      if (COMPACT.matches) this.toggle(this.current);
    } else this.trail = [];
    this.mark();
    this.refresh(true);
    this.onChange();
  }

  private back(): void {
    this.trail.pop();
    this.lab.show(this.trail.at(-1) ?? null);
  }

  public refreshWorld(): void {
    void this.world.render(() => this.refreshWorld()).then((parts) => keepScroll(this.worldBody, parts, true));
  }

  private refresh(fromTop = false): void {
    this.drawing += 1;
    const { drawing } = this;
    void this.content().then((parts) => {
      // Somebody who is typing or has the list open keeps it while time passes.
      const typing = this.body.contains(document.activeElement) && document.activeElement?.matches('input, select');
      if (drawing === this.drawing && !(typing && !fromTop)) keepScroll(this.body, parts, !fromTop);
    }, (error: Error) => {
      // What was looked at may not exist at another time.
      if (drawing !== this.drawing || !this.lab.detail) return;
      console.warn(error);
      this.lab.show(null);
    });
  }

  private async content(): Promise<HTMLElement[]> {
    const { detail } = this.lab;
    if (!detail) return this[this.current].render(() => this.refresh(true));
    const [title, parts] = await this.detailOf(detail);
    return [h('header.detail-head', {}, iconButton('back', 'Back', () => this.back()), h('h2', {}, title), iconButton('close', 'Close', () => this.lab.show(null))), h('div.panel-scroll', {}, ...parts)];
  }

  private async detailOf(detail: NonNullable<Lab['detail']>): Promise<[string, HTMLElement[]]> {
    switch (detail.kind) {
      case 'person': {
        const { row } = await this.lab.sim.person(detail.id);
        return [row.name, await this.people.detail(detail.id)];
      }
      case 'plot': return ['A plot', await this.plots.detail(detail.id)];
      case 'event': return ['What happened', await this.news.eventDetail(detail.id)];
      case 'rumour': return ['A rumour', await this.news.rumourDetail(detail.id)];
      case 'building': return [detail.label, this.town.building(detail)];
    }
  }
}

function keepScroll(body: HTMLElement, parts: readonly HTMLElement[], keep: boolean): void {
  const top = keep ? body.querySelector('.panel-scroll')?.scrollTop ?? 0 : 0;
  body.replaceChildren(...parts);
  const scroll = body.querySelector('.panel-scroll');
  if (scroll) scroll.scrollTop = top;
}
