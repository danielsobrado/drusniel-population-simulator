/** Who plans what in secret, how far they are, and how much of it has slipped out. */
import { isConspiracy, plotting, type PlotView } from '@drusniel/population-simulator';
import type { Lab } from '../app/Lab';
import { outcome } from './charts';
import { h, percent, plural, segmented, words } from './dom';
import { eventRow, personLink, townLink } from './NewsPanel';
import type { Panel } from './Panels';

const REASONS: Readonly<Record<string, string>> = {
  'let-go': 'was dismissed and has not forgotten it', 'rival-owner': 'wants a rival out of the way', feud: 'has an old feud to settle', greed: 'wants what is not theirs',
  hunger: 'cannot feed the family any longer', 'out-of-work': 'has been without work too long'
};

const meter = (label: string, share: number, tone: string): HTMLElement =>
  h('div.meter', { 'data-tone': tone }, h('span', {}, label), h('div.meter-bar', { role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(share * 100) }, h('div', { style: `width:${Math.round(Math.min(1, share) * 100)}%` })), h('span.meter-value', {}, percent(share)));

export class PlotsPanel implements Panel {
  private part = 'now';

  public constructor(private readonly lab: Lab) {}

  public async render(refresh: () => void): Promise<HTMLElement[]> {
    const { lab } = this;
    const here = lab.town?.town.settlementId;
    // Those of the open town first, then the ones closest to their deed.
    const all = [...(await lab.sim.plots())].sort((a, b) => Number(b.plot.settlementId === here) - Number(a.plot.settlementId === here) || (plotting(a.plot) ? b.plot.progress - a.plot.progress : (b.plot.ended ?? 0) - (a.plot.ended ?? 0)));
    const [now, ended] = [all.filter((p) => plotting(p.plot)), all.filter((p) => !plotting(p.plot))];
    const shown = this.part === 'now' ? now : ended;
    const hint = this.part === 'now' ? 'Nobody plots at the moment. Let time pass, or raise "Chance to begin a plot" under Rules.' : 'No plot has ended yet.';
    return [
      segmented('Plots', [{ id: 'now', label: `Under way (${now.length})` }, { id: 'ended', label: `Ended (${ended.length})` }], this.part, (id) => { this.part = id; refresh(); }),
      h('div.panel-scroll', {}, ...(shown.length === 0 ? [h('p.empty', {}, hint)] : shown.map((p) => this.card(p))))
    ];
  }

  private card({ plot, members }: PlotView): HTMLElement {
    const { lab } = this;
    const live = plotting(plot);
    const who = isConspiracy(plot) ? `Conspiracy of ${members.length}` : members.length === 2 ? 'Two in it' : 'Alone so far';
    return h('button.card', { onclick: () => lab.show({ kind: 'plot', id: plot.id }) },
      h('span.card-title', {}, words(plot.aim)),
      h('span.row-meta', {}, `${who}, ${lab.townName(plot.settlementId)}${live ? '' : `. ${words(outcome(plot.stage))}`}`),
      ...(live ? [meter('Ready', plot.progress, 'accent'), meter('Suspected', plot.suspicion, 'danger')] : []));
  }

  public async detail(id: string): Promise<HTMLElement[]> {
    const { lab } = this;
    const { plot, members, witnesses, events } = await lab.sim.plot(id);
    const live = plotting(plot);
    const leader = members.find((m) => m.role === 'leader') ?? members[0];
    return [
      h('p.lead', {}, `${words(plot.aim)}.`),
      h('p.meta', {}, `${leader.name} ${REASONS[plot.reason] ?? `has a reason: ${plot.reason.replaceAll('-', ' ')}`}. In `, townLink(lab, plot.settlementId), `. ${words(outcome(plot.stage))}.`),
      ...(live ? [meter('Ready', plot.progress, 'accent'), meter('Suspected', plot.suspicion, 'danger')] : [h('p.meta', {}, plot.known ? 'The guards know who was behind it.' : 'The guards never learned who was behind it.')]),
      h('h3', {}, isConspiracy(plot) ? `The conspirators (${members.length})` : 'Those in it'),
      ...members.map((m) => personLink(lab, m.id, m.name, `${m.role === 'leader' ? 'Leads it' : 'Is in it'}${m.alive ? '' : ', dead'}`)),
      ...(witnesses.length === 0 ? [] : [h('h3', {}, `${plural(witnesses.length, 'other')} who ${witnesses.length === 1 ? 'knows' : 'know'} of it`), ...witnesses.map((w) => personLink(lab, w.id, w.name, 'Was asked, or saw something'))]),
      ...(plot.target.kind === 'person' ? [h('h3', {}, 'Whom it is aimed at'), personLink(lab, plot.target.id, plot.target.name, 'Does not know')] : []),
      h('h3', {}, 'What has happened so far'),
      ...(events.length === 0 ? [h('p.meta', {}, 'Only talk.')] : events.map((e) => eventRow(e, () => lab.show({ kind: 'event', id: e.event.id }))))
    ];
  }
}
