/** Those known by name, and the story of each. */
import type { PersonRow } from '@drusniel/population-simulator';
import type { Lab } from '../app/Lab';
import { count, h, icon, words } from './dom';
import { personLink, townLink } from './NewsPanel';
import type { Panel } from './Panels';

const QUESTIONS = ['Who are you?', 'Any news?', 'What about your family?', 'What is your work?', 'How are times?'];
const TIES: Readonly<Record<string, readonly [from: string, to: string]>> = {
  parent: ['Child', 'Parent'], spouse: ['Spouse', 'Spouse'], sibling: ['Sibling', 'Sibling'], friend: ['Friend', 'Friend'], rival: ['Rival', 'Rival'], mentor: ['Taught them', 'Mentor'], employer: ['Works for them', 'Employer']
};

const about = ({ age, profession, role, alive }: PersonRow): string => `${count(age)}, ${profession ?? words(role).toLowerCase()}${alive ? '' : ', dead'}`;

export class PeoplePanel implements Panel {
  private wanted = '';
  public onFind: (id: string) => void = () => undefined;
  public canFind: (id: string) => boolean = () => false;

  public constructor(private readonly lab: Lab) {}

  public async render(): Promise<HTMLElement[]> {
    const { lab } = this;
    const people = lab.town?.people ?? [];
    const list = h('div.panel-scroll');
    const fill = (): void => {
      const text = this.wanted.trim().toLowerCase();
      const found = people.filter((p) => !text || `${p.name} ${p.profession ?? ''} ${p.role} ${p.mood}`.toLowerCase().includes(text));
      list.replaceChildren(...(found.length === 0 ? [h('p.empty', {}, 'Nobody of that name or trade.')] : found.slice(0, 120).map((p) => personLink(lab, p.id, p.name, `${about(p)}${p.alive && p.mood ? `, ${p.mood}` : ''}`))));
    };
    fill();
    const search = h('input', {
      type: 'search', placeholder: 'Name, trade or mood', 'aria-label': 'Search people', value: this.wanted,
      oninput: (e: Event) => { this.wanted = (e.target as HTMLInputElement).value; fill(); }
    });
    const living = people.filter((p) => p.alive).length;
    return [h('div.filters', {}, h('label.search-field', {}, icon('search'), search)), h('p.panel-note', {}, `${count(living)} of the ${count(lab.town?.town.population ?? 0)} in ${lab.town?.town.name ?? 'town'} are known by name.`), list];
  }

  public async detail(id: string): Promise<HTMLElement[]> {
    const { lab } = this;
    const { row, context, life, told, plots } = await lab.sim.person(id);
    const answer = h('p.speech', { 'aria-live': 'polite' }, row.alive ? told.greeting || told.self : 'The dead do not answer.');
    const ask = async (question: string): Promise<void> => {
      answer.textContent = await lab.sim.ask(id, question);
    };
    const free = h('input', { type: 'text', placeholder: 'Ask something', 'aria-label': 'Ask something', maxlength: 200 }) as HTMLInputElement;
    const form = h('form.ask', { onsubmit: (e: Event) => { e.preventDefault(); if (free.value.trim()) void ask(free.value); } }, free, h('button.button', { type: 'submit' }, 'Ask'));
    const { relationships, knowledge, work, identity } = context;
    return [
      h('p.meta', {}, `${words(about(row))}. ${row.ancestry === 'unspecified' ? '' : `${words(row.ancestry)}. `}Lives in `, townLink(lab, row.settlementId), work.workplace ? `, works at ${work.workplace}.` : '.'),
      ...(this.canFind(id) ? [h('button.button.wide', { onclick: () => this.onFind(id) }, icon('pin'), 'Go to them in the town')] : []),
      h('p.lead', {}, told.detailed || told.short),
      ...(row.alive ? [h('h3', {}, 'Talk'), answer, h('div.chips', {}, ...QUESTIONS.map((q) => h('button.chip', { onclick: () => void ask(q) }, q))), form] : []),
      ...(plots.length === 0 ? [] : [h('h3', {}, 'Secrets'), ...plots.map(({ plot }) => h('button.row.is-link', { onclick: () => lab.show({ kind: 'plot', id: plot.id }) },
        h('span.row-main', {}, `${words(plot.aim)}`), h('span.row-meta', {}, plot.members.some((m) => m.personId === id) ? 'Is in it' : plot.target.id === id ? 'It is aimed at them' : 'Knows of it'), icon('chevron')))]),
      ...(relationships.length === 0 ? [] : [h('h3', {}, 'Family and others'), ...relationships.slice(0, 24).map((t) => t.with.startsWith('business:') ? h('div.row', {}, h('span.row-main', {}, t.name), h('span.row-meta', {}, t.until ? 'Worked there' : 'Works there')) : personLink(lab, t.with, t.name, `${TIES[t.kind]?.[t.direction === 'from' ? 0 : 1] ?? words(t.kind)}${t.alive ? '' : ', dead'}${t.until ? ', in the past' : ''}`))]),
      ...(knowledge.length === 0 ? [] : [h('h3', {}, 'What they have heard'), h('ul.plain', {}, ...knowledge.slice(-8).reverse().map((k) => h('li', {}, `${k.event} `, h('span.row-meta', {}, `${k.how}, ${k.learned}${k.wouldTell ? '' : '. Would not tell'}`))))]),
      h('h3', {}, 'Their life'),
      h('p.row-meta', {}, `Born ${identity.born} in ${identity.birthplace}.`),
      h('ol.life', {}, ...[...life].reverse().slice(0, 60).map((e) => h('li', {}, h('button.text-row', { onclick: () => lab.show({ kind: 'event', id: e.id }) }, h('span.row-meta', {}, e.date), h('span', {}, e.summary)))))
    ];
  }
}
