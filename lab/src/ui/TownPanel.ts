/** One town in numbers, and what an author may bring about in it. */
import type { Intervention } from '@drusniel/population-simulator';
import type { Detail, Lab } from '../app/Lab';
import { lineChart } from './charts';
import { count, h, percent, plural, sentence, words } from './dom';
import { eventRow, personLink } from './NewsPanel';
import type { Panel } from './Panels';

const GRANARY_SHARE = 0.6;
const BANDITS = 25;

export class TownPanel implements Panel {
  public onFind: (id: string) => void = () => undefined;

  public constructor(private readonly lab: Lab) {}

  public async render(): Promise<HTMLElement[]> {
    const { lab } = this;
    if (!lab.town) return [h('p.empty', {}, 'No town is open.')];
    const { town, record, prices } = lab.town;
    const id = town.settlementId;
    const select = h('select', { 'aria-label': 'Town', onchange: (e: Event) => void lab.selectTown((e.target as HTMLSelectElement).value) },
      ...[...lab.overview.towns].sort((a, b) => a.name.localeCompare(b.name)).map((t) => h('option', { value: t.id, selected: t.id === id }, `${t.name} (${count(t.population)})`)));
    const { points, date } = lab.overview;
    const year = (day: number): string => `Year ${date.year - Math.floor(date.day / 360) + Math.floor(day / 360)}, month ${Math.floor((day % 360) / 30) + 1}`;
    const series = (value: (p: (typeof points)[number]) => number): { label: string; value: number }[] => points.map((p) => ({ label: year(p.day), value: value(p) }));
    const news = await lab.sim.events({ entity: id, minImportance: 3, newestFirst: true, limit: 6, sources: ['simulation', 'player', 'intervention'] });
    const needs = town.society.needs.filter((n) => n.status !== 'ok');
    const work = new Map<string, { all: number; posts: number; filled: number }>();
    for (const { kind, staff, filled } of town.society.businesses) {
      const row = work.get(kind) ?? { all: 0, posts: 0, filled: 0 };
      work.set(kind, { all: row.all + 1, posts: row.posts + staff, filled: row.filled + filled });
    }
    const businesses = [...work].map(([kind, row]) => ({ kind, ...row })).sort((a, b) => b.filled - a.filled);
    const routes = lab.overview.routes.filter((r) => r.settlementId === id);
    return [
      h('div.filters', {}, select),
      h('div.panel-scroll', {},
        h('p.meta', {}, `${words(record.class)} of ${record.stateName}${record.provinceName ? `, ${record.provinceName}` : ''}. ${words(town.environment ?? '')}${town.climate.hazard ? `. ${words(town.climate.hazard)} this season` : ''}.`),
        lineChart('People', series((p) => p.population[id] ?? 0), count),
        lineChart('Without work', series((p) => p.unemployed[id] ?? 0), count, { from: 0 }),
        lineChart('Bandits on all roads', series((p) => p.bandits), count, { from: 0 }),
        h('dl.facts', {},
          h('dt', {}, 'Food in store'), h('dd', {}, percent(town.economy.food.security)),
          h('dt', {}, 'Treasury'), h('dd', {}, count(town.economy.treasury)),
          h('dt', {}, 'Born and died'), h('dd', {}, `${count(town.births)} and ${count(town.deaths)}`),
          h('dt', {}, 'Came and left'), h('dd', {}, `${count(town.immigrants)} and ${count(town.emigrants)}`)),
        ...(needs.length === 0 ? [] : [h('h3', {}, 'What is lacking'), ...needs.map((n) => h('p.need', { 'data-status': n.status }, h('strong', {}, `${n.label}: ${n.status}. `), sentence(n.explanation)))]),
        h('h3', {}, 'What if'),
        h('p.meta', {}, 'The moment before is kept, so that you can compare or go back.'),
        h('div.chips', {},
          this.deed('Spoil the granary', { kind: 'granary-loss', settlementId: id, share: GRANARY_SHARE }),
          ...(routes[0] ? [this.deed('Bandits take the road', { kind: 'bandit-surge', routeId: routes[0].id, bandits: BANDITS })] : []),
          this.deed('Burn a tavern', this.fire('tavern')),
          this.deed('Burn a smithy', this.fire('smithy'))),
        ...(news.length === 0 ? [] : [h('h3', {}, 'Lately'), ...news.map((e) => eventRow(e, () => lab.show({ kind: 'event', id: e.event.id })))]),
        h('h3', {}, 'Work'),
        h('table.numbers', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Kind'), h('th', {}, 'Places'), h('th', {}, 'Workers'), h('th', {}, 'Posts'))),
          h('tbody', {}, ...businesses.map((b) => h('tr', {}, h('td', {}, words(b.kind)), h('td', {}, count(b.all)), h('td', {}, count(b.filled)), h('td', {}, count(b.posts)))))),
        h('h3', {}, 'Prices'),
        h('table.numbers', {}, h('tbody', {}, ...Object.entries(prices).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([good, price]) => h('tr', {}, h('td', {}, good), h('td', {}, price.toFixed(2)))))))
    ];
  }

  private fire(kind: string): Intervention | null {
    const found = this.lab.town?.town.society.businesses.find((b) => b.kind === kind);
    return found ? { kind: 'disaster', businessId: found.id, cause: 'fire' } : null;
  }

  private deed(label: string, spec: Intervention | null): HTMLElement {
    return h('button.chip', { disabled: spec === null, onclick: async () => {
      if (!spec) return;
      const event = await this.lab.intervene(spec, label);
      if (event) this.lab.show({ kind: 'event', id: event.event.id });
    } }, label);
  }

  public building(detail: Extract<Detail, { kind: 'building' }>): HTMLElement[] {
    const { lab } = this;
    const business = lab.town?.town.society.businesses.find((b) => b.id === detail.businessId);
    const people = (lab.town?.people ?? []).filter((p) => detail.people.includes(p.id));
    return [
      h('p.lead', {}, business ? `${words(business.kind)} with ${business.filled} of ${plural(business.staff, 'post')} filled.` : people.length > 0 ? `${plural(people.length, 'person', 'people')} known by name live here.` : 'One of the many homes of people without a name.'),
      ...(business?.good ? [h('p.meta', {}, `Makes ${business.good.toLowerCase()}. A day's work is worth ${business.wage} copper.`)] : []),
      ...people.map((p) => personLink(lab, p.id, p.name, `${count(p.age)}, ${p.profession ?? words(p.role).toLowerCase()}`)),
      ...(business ? [h('h3', {}, 'What if'), h('div.chips', {}, this.deed('Burn it down', { kind: 'disaster', businessId: business.id, cause: 'fire' }), this.deed('Let it collapse', { kind: 'disaster', businessId: business.id, cause: 'collapse' }))] : [])
    ];
  }
}
