/** Elements from `tag.class.class`. Text always goes in as text: names come from maps that anybody may open. */
export type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

export function h(what: string, props: Props = {}, ...children: Child[]): HTMLElement {
  const [tag, ...classes] = what.split('.');
  const element = document.createElement(tag || 'div');
  if (classes.length > 0) element.className = classes.join(' ');
  if (tag === 'button') (element as HTMLButtonElement).type = 'button';
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value as EventListener);
    else if (name === 'style') element.style.cssText = String(value);
    else if (name === 'value') (element as HTMLInputElement).value = String(value);
    else element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) element.append(child instanceof Node ? child : String(child));
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';
export function s(tag: string, props: Props = {}, ...children: (Node | string)[]): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(props)) if (value !== undefined && value !== null) name.startsWith('on') ? element.addEventListener(name.slice(2), value as EventListener) : element.setAttribute(name, String(value));
  element.append(...children);
  return element;
}

/** Stroke icons on a 24 unit grid. */
const PATHS = {
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  month: 'm8 5 9 7-9 7M19 5v14',
  year: 'm5 5 7 7-7 7M13 5l7 7-7 7',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'm14 6-6 6 6 6',
  chevron: 'm9 6 6 6-6 6',
  more: 'M4.5 7h15M4.5 12h15M4.5 17h15',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20',
  scenes: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  news: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7.5 9h6M7.5 12.5h6M7.5 16h4',
  plots: 'M12 4c4.5 0 8 4 9 6-1 2-4.5 6-9 6s-8-4-9-6c1-2 4.5-6 9-6ZM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM5 20 19 3',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.2M18 14.5c2.2.8 3.5 2.6 3.5 5.5',
  town: 'M3 20V10l5-4 5 4v10M13 20v-7l4-3 4 3v7M2 20h20M7 20v-4h2v4',
  map: 'm3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  overview: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z',
  pin: 'M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21ZM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  save: 'M12 4v11M7.5 11l4.5 4.5L16.5 11M4 19.5h16',
  open: 'M3 19V5h6l2 3h9v3M3 19l3-8h16l-3 8z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  reset: 'M4 5v5h5M4.6 10a8 8 0 1 1-.4 4'
} as const;

export type IconName = keyof typeof PATHS;
export const icon = (name: IconName): SVGElement => s('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: PATHS[name] }));

export const iconButton = (name: IconName, label: string, onclick: () => void, props: Props = {}): HTMLElement => h('button.icon-button', { 'aria-label': label, title: label, onclick, ...props }, icon(name));

export function segmented(label: string, options: readonly { readonly id: string; readonly label: string }[], chosen: string, onChoose: (id: string) => void): HTMLElement {
  return h('div.segmented', { role: 'group', 'aria-label': label }, ...options.map((o) => h('button', { 'aria-pressed': String(o.id === chosen), onclick: () => onChoose(o.id) }, o.label)));
}

const NUMBER = new Intl.NumberFormat('en');
export const count = (value: number): string => NUMBER.format(Math.round(value));
export const percent = (share: number): string => `${Math.round(share * 100)}%`;
export const words = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replaceAll(/[-_]/g, ' ');
export const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
/** The first letter large, as sentences from the simulation may begin with a small one. */
export const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.');
