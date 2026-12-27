/** Small line charts, one measure each, and the strip of time below the town. */
import type { EventView, PlotView } from '@drusniel/population-simulator';
import { h, s, words } from './dom';

export interface Sample {
  readonly label: string;
  readonly value: number;
}

const [WIDTH, HEIGHT] = [268, 64];

/** One line with its latest value; touch or hover tells the others. */
export function lineChart(title: string, samples: readonly Sample[], format: (value: number) => string, { from }: { readonly from?: number } = {}): HTMLElement {
  const last = samples.at(-1);
  const value = h('strong', {}, last ? format(last.value) : 'no record');
  const when = h('span.chart-when', {}, last?.label ?? '');
  const figure = h('figure.chart', {}, h('figcaption', {}, h('span', {}, title), value, when));
  if (samples.length < 2 || !last) return figure;
  const values = samples.map((d) => d.value);
  const [low, high] = [from ?? Math.min(...values), Math.max(...values)];
  const span = Math.max(high - low, Math.abs(high) * 0.02, 1e-6);
  const x = (i: number): number => 4 + (i / (samples.length - 1)) * (WIDTH - 8);
  const y = (v: number): number => HEIGHT - 8 - ((v - low) / span) * (HEIGHT - 18);
  const cross = s('line', { y1: 2, y2: HEIGHT - 6, class: 'chart-cross', visibility: 'hidden' });
  const dot = s('circle', { r: 4, class: 'chart-dot', cx: x(samples.length - 1), cy: y(last.value) });
  const svg = s('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', 'aria-label': `${title}: from ${format(values[0])} to ${format(last.value)}, lowest ${format(Math.min(...values))}, highest ${format(high)}` },
    s('line', { x1: 0, x2: WIDTH, y1: HEIGHT - 6, y2: HEIGHT - 6, class: 'chart-base' }),
    s('polyline', { points: samples.map((d, i) => `${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' '), class: 'chart-line' }), cross, dot);
  const point = (i: number): void => {
    value.textContent = format(samples[i].value);
    when.textContent = samples[i].label;
    dot.setAttribute('cx', String(x(i)));
    dot.setAttribute('cy', String(y(samples[i].value)));
    for (const end of ['x1', 'x2']) cross.setAttribute(end, String(x(i)));
  };
  svg.addEventListener('pointermove', (event) => {
    const { left, width } = svg.getBoundingClientRect();
    cross.setAttribute('visibility', 'visible');
    point(Math.min(samples.length - 1, Math.max(0, Math.round((((event as PointerEvent).clientX - left) / width) * (samples.length - 1)))));
  });
  svg.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    point(samples.length - 1);
  });
  figure.append(svg);
  return figure;
}

export interface StripData {
  readonly day: number;
  readonly startYear: number;
  readonly plots: readonly PlotView[];
  readonly events: readonly EventView[];
}

const OUTCOME: Readonly<Record<string, string>> = { gathering: 'under way', preparing: 'under way', done: 'carried out', failed: 'failed', exposed: 'found out', abandoned: 'given up' };
export const outcome = (stage: string): string => OUTCOME[stage] ?? stage;

/** Plots as bars from their beginning to their end, and what weighed most as marks, over all the days so far. */
export function timeStrip({ day, startYear, plots, events }: StripData, width: number, on: { readonly plot: (id: string) => void; readonly event: (id: string) => void }): SVGElement {
  const height = 58;
  const days = Math.max(360, day);
  const x = (d: number): number => 6 + (Math.max(0, d) / days) * (width - 12);
  const years = days / 360;
  const every = [1, 2, 5, 10, 20, 50, 100].find((n) => (n / years) * width > 44) ?? 100;
  const marks: SVGElement[] = [];
  for (let year = 0; year <= years; year += every) {
    marks.push(s('line', { x1: x(year * 360), x2: x(year * 360), y1: 2, y2: height - 14, class: 'strip-year' }), s('text', { x: Math.min(x(year * 360) + 3, width - 28), y: height - 3, class: 'strip-label' }, String(startYear + year)));
  }
  // Rows of plots that do not overlap; more than fit share the last.
  const ends: number[] = [];
  const bars = [...plots].sort((a, b) => a.plot.began - b.plot.began).map(({ plot, label, members }) => {
    const [from, to] = [x(plot.began), Math.max(x(plot.ended ?? day), x(plot.began) + 5)];
    let row = ends.findIndex((end) => end + 2 <= from);
    if (row < 0) row = Math.min(2, ends.length);
    ends[row] = to;
    const conspiracy = members.length >= 3 ? 'Conspiracy: ' : '';
    return s('rect', { x: from, y: 3 + row * 8, width: to - from, height: 6, rx: 3, class: 'strip-plot', 'data-stage': plot.stage, tabindex: 0, role: 'button', 'aria-label': `${label}, ${outcome(plot.stage)}`, onclick: () => on.plot(plot.id), onkeydown: (e: Event) => (e as KeyboardEvent).key === 'Enter' && on.plot(plot.id) },
      s('title', {}, `${conspiracy}${words(plot.aim)} (${outcome(plot.stage)})`));
  });
  const dots = events.map(({ event, date }) => s('circle', { cx: x(event.day), cy: 34, r: event.importance >= 5 ? 5 : 3.2, class: 'strip-event', onclick: () => on.event(event.id) }, s('title', {}, `${date}: ${event.summary}`)));
  return s('svg', { class: 'strip', width, height, viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': `Plots and great events of ${Math.ceil(years)} years` }, ...marks, ...bars, ...dots, s('line', { x1: x(day), x2: x(day), y1: 0, y2: height - 14, class: 'strip-now' }));
}
