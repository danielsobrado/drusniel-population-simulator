/** What happened, and what is talked about. */
import type { EventView, Rumour } from '@drusniel/population-simulator';
import type { Lab } from '../app/Lab';
import { h, icon, plural, segmented, sentence, words } from './dom';
import type { Panel } from './Panels';

const CHRONICLE = 60;
const WEIGHTS = [{ id: '1', label: 'All' }, { id: '3', label: 'Notable' }, { id: '5', label: 'Grave' }];

export class NewsPanel implements Panel {
  private part: 'chronicle' | 'rumours' = 'chronicle';
  private weight = '3';
  private here = true;
  public onRumour: (rumour: Rumour | null) => void = () => undefined;

  public constructor(private readonly lab: Lab) {}

  public openPart(part: 'chronicle' | 'rumours'): void {
    this.part = part;
  }

  public async render(refresh: () => void): Promise<HTMLElement[]> {
    const { lab } = this;
    const switchPart = segmented('News', [{ id: 'chronicle', label: 'Chronicle' }, { id: 'rumours', label: 'Rumours' }], this.part, (id) => {
      this.part = id as typeof this.part;
      refresh();
    });
    const where = h('button.chip', { 'aria-pressed': String(this.here), onclick: () => { this.here = !this.here; refresh(); } }, this.here ? `Only ${lab.town?.town.name ?? 'here'}` : 'All towns');
    const list = this.part === 'rumours' ? await this.rumours() : await this.chronicle(refresh);
    return [switchPart, h('div.filters', {}, where, ...list.filters), h('div.panel-scroll', {}, ...list.rows)];
  }

  private async chronicle(refresh: () => void): Promise<{ filters: HTMLElement[]; rows: HTMLElement[] }> {
    const { lab } = this;
    const id = lab.town?.town.settlementId;
    const events = await lab.sim.events({ ...(this.here && id && { entity: id }), minImportance: Number(this.weight), sources: ['simulation', 'player', 'intervention'], newestFirst: true, limit: CHRONICLE });
    const filters = [segmented('Weight', WEIGHTS, this.weight, (w) => { this.weight = w; refresh(); })];
    if (events.length === 0) return { filters, rows: [h('p.empty', {}, 'Nothing yet. Let a few months pass, or show all events.')] };
    return { filters, rows: events.map((e) => eventRow(e, () => lab.show({ kind: 'event', id: e.event.id }))) };
  }

  private async rumours(): Promise<{ filters: HTMLElement[]; rows: HTMLElement[] }> {
    const { lab } = this;
    const id = lab.town?.town.settlementId;
    const all = await lab.sim.rumours();
    const told = this.here && id ? all.filter((r) => r.towns.includes(id)) : all;
    // What has come farthest first, then the weightiest.
    const rumours = [...told].sort((a, b) => b.towns.length - a.towns.length || b.event.importance - a.event.importance || b.event.day - a.event.day).slice(0, CHRONICLE);
    if (rumours.length === 0) return { filters: [], rows: [h('p.empty', {}, 'Nobody talks of anything new. News ages after a few months.')] };
    return {
      filters: [],
      rows: rumours.map((r) => h('button.row', { onclick: () => lab.show({ kind: 'rumour', id: r.event.id }) },
        h('span.row-main', {}, sentence(r.event.summary)),
        h('span.row-meta', {}, `${r.towns.length > 1 ? `Told in ${r.towns.length} towns` : `Only in ${lab.townName(r.towns[0])}`}${r.heard ? `, known by ${plural(r.heard, 'named person', 'named people')}` : ''}${r.heading.length ? `, on its way to ${lab.townName(r.heading[0].to)}` : ''}`)))
    };
  }

  public async rumourDetail(id: string): Promise<HTMLElement[]> {
    const { lab } = this;
    const [rumours, event, hearers] = await Promise.all([lab.sim.rumours(), lab.sim.event(id), lab.sim.hearers(id)]);
    const rumour = rumours.find((r) => r.event.id === id);
    this.onRumour(rumour ?? null);
    const travel = rumour
      ? [...rumour.towns.map((t, i) => h('li', {}, townLink(lab, t), i === 0 ? ' where it happened' : ' tells it too')), ...rumour.heading.map((x) => h('li', {}, townLink(lab, x.to), ` will hear of it in ${plural(Math.max(1, x.arriveDay - lab.overview.date.day), 'day')}`))]
      : [h('li', {}, 'Nobody tells it any more.')];
    return [
      h('p.lead', {}, sentence(event.event.summary)), h('p.meta', {}, event.date),
      h('h3', {}, 'How far it has come'), h('ul.plain', {}, ...travel),
      h('h3', {}, `Who has heard it (${hearers.length})`),
      hearers.length === 0 ? h('p.meta', {}, 'None of the people known by name.') : h('div', {}, ...hearers.slice(0, 40).map((p) => personLink(lab, p.id, p.name, `${p.profession ?? p.role} in ${lab.townName(p.settlementId)}`))),
      h('button.button.wide', { onclick: () => lab.show({ kind: 'event', id }) }, 'What led to it')
    ];
  }

  public async eventDetail(id: string): Promise<HTMLElement[]> {
    const { lab } = this;
    const { event, date, people, causes, consequences } = await lab.sim.event(id);
    const chain = (title: string, events: typeof causes): HTMLElement[] => (events.length === 0 ? [] : [h('h3', {}, title), ...events.slice(0, 20).map((e) => h('button.row', { onclick: () => lab.show({ kind: 'event', id: e.id }) }, h('span.row-main', {}, sentence(e.summary))))]);
    const seen = new Set<string>();
    return [
      h('p.lead', {}, sentence(event.summary)),
      h('p.meta', {}, `${date}, ${event.settlementId ? lab.townName(event.settlementId) : 'on the road'}. ${words(event.category)}.`),
      ...(people.length === 0 ? [] : [h('h3', {}, 'Who was in it'), ...people.filter((p) => !seen.has(p.id) && seen.add(p.id)).map((p) => personLink(lab, p.id, p.name, words(p.role)))]),
      ...chain('What led to it', causes), ...chain('What came of it', consequences)
    ];
  }
}

export function eventRow({ event, date }: Pick<EventView, 'event' | 'date'>, onclick: () => void): HTMLElement {
  return h('button.row', { onclick, 'data-weight': event.importance }, h('span.row-main', {}, sentence(event.summary)), h('span.row-meta', {}, date));
}

export const personLink = (lab: Lab, id: string, name: string, about: string): HTMLElement =>
  h('button.row.is-link', { onclick: () => lab.show({ kind: 'person', id }) }, h('span.row-main', {}, name), h('span.row-meta', {}, about), icon('chevron'));

export const townLink = (lab: Lab, id: string): HTMLElement =>
  lab.overview.towns.some((t) => t.id === id) ? h('button.text-link', { onclick: () => void lab.selectTown(id) }, lab.townName(id)) : h('span', {}, lab.townName(id));
