/** Where a simulation begins, its rules, how it looks, and moments kept to compare. */
import { Lab } from '../app/Lab';
import { GROUPS, SCENES, type Field } from '../app/config';
import type { StageOptions } from '../scene/TownStage';
import type { Talk } from '../talk/Talk';
import { DRESSING, type HourId, type QualityId } from '../town/dressing';
import { count, h, icon, plural, segmented, words } from './dom';
import type { Panel } from './Panels';
import { talkSettings } from './talkSettings';

export interface LibraryLine {
  readonly name: string;
  readonly version: string;
  readonly offers: string;
  readonly missing: readonly string[];
}

/** What the picture can be changed to, told by the libraries once they are loaded. */
export interface Choices {
  readonly looks: readonly { readonly id: string; readonly label: string }[];
  readonly styles: readonly string[];
  readonly libraries: readonly LibraryLine[];
  readonly backend: string;
}

/** Days into a year at which a simulation of one's own opens. */
const EARLY_SUMMER = 150;

type Part = 'scenes' | 'rules' | 'settings' | 'moments';

export class WorldPanel implements Panel {
  private part: Part = 'scenes';
  private readonly draft: Record<string, number> = {};
  private comparison: HTMLElement | null = null;
  public choices: Choices | null = null;
  public onOptions: (options: StageOptions) => void = () => undefined;

  public constructor(private readonly lab: Lab, public options: StageOptions, private readonly talk: Talk) {
    lab.on('start', () => {
      for (const path of Object.keys(this.draft)) delete this.draft[path];
      this.comparison = null;
    });
  }

  public async render(refresh: () => void): Promise<HTMLElement[]> {
    const parts = segmented('World', [{ id: 'scenes', label: 'Scenes' }, { id: 'rules', label: 'Rules' }, { id: 'settings', label: 'Settings' }, { id: 'moments', label: 'Moments' }], this.part, (id) => {
      this.part = id as Part;
      refresh();
    });
    const body = await { scenes: () => this.scenes(), rules: () => this.rules(refresh), settings: () => this.settings(refresh), moments: () => this.kept(refresh) }[this.part]();
    return [parts, ...body];
  }

  private scenes(): HTMLElement[] {
    const { lab } = this;
    const states = lab.world.states.filter((s) => s.settlementCount > 0);
    const state = h('select', { 'aria-label': 'Realm' }, ...states.map((s) => h('option', { value: s.name }, `${s.name} (${plural(s.settlementCount, 'town')})`))) as HTMLSelectElement;
    const most = h('input', { type: 'number', min: 1, max: 60, value: 6, 'aria-label': 'Towns' }) as HTMLInputElement;
    const years = h('input', { type: 'number', min: 0, max: 50, value: 1, 'aria-label': 'Years played before' }) as HTMLInputElement;
    const seed = h('input', { type: 'number', min: 1, max: 999999, value: lab.recipe?.seed ?? 42, 'aria-label': 'Seed' }) as HTMLInputElement;
    const within = (input: HTMLInputElement): number => Math.min(Number(input.max), Math.max(Number(input.min), Math.round(Number(input.value) || 0)));
    const begin = (e: Event): void => {
      e.preventDefault();
      void lab.begin({ label: `${state.value}, seed ${within(seed)}`, scope: { type: 'state', name: state.value, most: within(most) }, seed: within(seed), days: within(years) * 360 + EARLY_SUMMER, changes: {}, deeds: [] });
    };
    return [h('div.panel-scroll', {},
      ...SCENES.map((scene) => h('button.card', { 'aria-pressed': String(lab.recipe?.label === scene.label), onclick: () => void lab.playScene(scene) }, h('span.card-title', {}, scene.label), h('span.row-meta', {}, scene.description))),
      h('h3', {}, 'Begin your own'),
      h('form.own', { onsubmit: begin }, h('label', {}, 'Realm', state), h('label', {}, 'Towns', most), h('label', {}, 'Years before', years), h('label', {}, 'Seed', seed), h('button.button.is-primary', { type: 'submit' }, 'Begin')))];
  }

  private rules(refresh: () => void): HTMLElement[] {
    const { lab } = this;
    const changed = Object.keys(this.draft).length > 0;
    const apply = (): void => void lab.begin({ ...lab.present, changes: { ...lab.recipe.changes, ...this.draft } });
    const field = ({ path, label, min, max, step }: Field): HTMLElement => {
      const now = this.draft[path] ?? lab.rule(path);
      const base = Lab.defaultRule(path);
      const output = h('output', {}, String(now));
      const row = h('label.slider', { 'data-changed': now !== base || undefined }, h('span', {}, label), output);
      const input = h('input', { type: 'range', min, max, step, value: now, 'aria-label': label, oninput: () => {
        const value = Number(input.value);
        output.textContent = String(value);
        row.toggleAttribute('data-changed', value !== base);
        if (value === lab.rule(path)) delete this.draft[path];
        else this.draft[path] = value;
        bar.hidden = Object.keys(this.draft).length === 0;
      } }) as HTMLInputElement;
      row.append(input);
      return row;
    };
    const bar = h('div.apply', { hidden: !changed }, h('p', {}, 'Rules hold from the first day, so the simulation is played again up to today.'), h('div.apply-row', {},
      h('button.button.is-primary', { onclick: apply }, 'Play again with these'),
      h('button.button', { onclick: () => { for (const path of Object.keys(this.draft)) delete this.draft[path]; refresh(); } }, 'Undo')));
    const usual = Object.keys(lab.recipe.changes).length > 0 ? [h('button.button.wide', { onclick: () => void lab.begin({ ...lab.present, changes: {} }) }, icon('reset'), 'Back to the usual rules')] : [];
    return [h('div.panel-scroll', {}, ...GROUPS.map((g) => h('section', {}, h('h3', {}, g.label), ...g.fields.map(field))), ...usual), bar];
  }

  private async settings(refresh: () => void): Promise<HTMLElement[]> {
    const { options, choices } = this;
    const set = (changes: Partial<StageOptions>): void => {
      this.options = { ...options, ...changes };
      this.onOptions(this.options);
      refresh();
    };
    const talk = await talkSettings(this.talk, refresh);
    if (!choices) return [h('div.panel-scroll', {}, h('p.empty', {}, 'The libraries are still loading, or this browser cannot draw the towns.'), ...talk)];
    return [h('div.panel-scroll', {},
      h('h3', {}, 'Time of day'), segmented('Time of day', Object.entries(DRESSING.hours).map(([id, { label }]) => ({ id, label })), options.hour, (hour) => set({ hour: hour as HourId })),
      h('h3', {}, 'Finish of the houses'), segmented('Finish of the houses', choices.looks, options.look, (look) => set({ look })),
      h('h3', {}, 'Picture'), h('div.chips', { role: 'group', 'aria-label': 'Picture' }, ...choices.styles.map((id) => h('button.chip', { 'aria-pressed': String(id === options.style), onclick: () => set({ style: id }) }, words(id)))),
      h('h3', {}, 'Detail'), segmented('Detail', Object.keys(DRESSING.quality).map((id) => ({ id, label: words(id) })), options.quality, (quality) => set({ quality: quality as QualityId })),
      h('p.meta', {}, `${DRESSING.quality[options.quality].buildings} buildings and up to ${DRESSING.quality[options.quality].named} known people. Drawn with ${choices.backend}.`),
      ...talk,
      h('h3', {}, 'Libraries'),
      ...choices.libraries.map(({ name, version, offers, missing }) => h('div.library', {}, h('p', {}, h('strong', {}, name), ` ${version}`), h('p.row-meta', {}, offers),
        missing.length === 0 ? h('p.row-meta', {}, 'Has all that the towns ask for.') : h('details', {}, h('summary', {}, `${plural(missing.length, 'wish', 'wishes')} met by something else`), h('ul.plain', {}, ...missing.map((m) => h('li', {}, m)))))))];
  }

  private kept(refresh: () => void): HTMLElement[] {
    const { lab } = this;
    const compare = async (index: number, sameDay: boolean): Promise<void> => {
      this.comparison = await this.compared(index, sameDay);
      refresh();
    };
    return [h('div.panel-scroll', {},
      h('button.button.wide', { onclick: () => void lab.keep() }, icon('plus'), 'Keep this moment'),
      ...(lab.moments.length === 0 ? [h('p.empty', {}, 'Keep a moment to come back to it, or to see what would have happened without a change.')] : []),
      ...lab.moments.map((m, i) => h('div.moment', {}, h('strong', {}, m.label), h('span.row-meta', {}, `Day ${count(m.day)}`), h('div.chips', {},
        h('button.chip', { onclick: () => void lab.goBack(i) }, 'Go back'),
        h('button.chip', { onclick: () => void compare(i, false) }, 'Then and now'),
        h('button.chip', { onclick: () => void compare(i, true) }, 'Without the change')))),
      this.comparison)];
  }

  private async compared(index: number, sameDay: boolean): Promise<HTMLElement> {
    const { settlements, people, dates } = await this.lab.sim.compareWith(index, { sameDay });
    const rows = settlements.flatMap(({ name, measures }) => Object.entries(measures).filter(([, m]) => Math.abs(m.delta) > 1e-6).map(([key, m]) => ({ name, key, ...m, weight: Math.abs(m.delta) / Math.max(1e-6, Math.abs(m.a), Math.abs(m.b)) })))
      .sort((a, b) => b.weight - a.weight).slice(0, 24);
    const text = (v: number): string => (Math.abs(v) >= 100 ? count(v) : String(Math.round(v * 100) / 100));
    return h('section', {}, h('h3', {}, sameDay ? 'Without the change, and as it is' : `${dates.a}, and now`),
      h('p.meta', {}, `The lives of ${plural(people.changed.length, 'known person', 'known people')} went another way.`),
      rows.length === 0 ? h('p.meta', {}, 'No difference in the towns.') : h('table.numbers', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Town'), h('th', {}, 'Measure'), h('th', {}, sameDay ? 'Without' : 'Then'), h('th', {}, 'Now'))),
        h('tbody', {}, ...rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, words(r.key.replace(/([A-Z])/g, ' $1').toLowerCase())), h('td', {}, text(r.a)), h('td', {}, text(r.b)))))));
  }
}
