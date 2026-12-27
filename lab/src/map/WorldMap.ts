/** The map of the world: land, borders, roads and towns, with what moves between them. */
import type { Overview, Rumour } from '@drusniel/population-simulator';

interface Cell { readonly v: readonly number[]; readonly h: number; readonly biome: number; readonly state: number }
interface Pack {
  readonly cells: readonly Cell[];
  readonly vertices: readonly { readonly p: readonly [number, number] }[];
  readonly rivers?: readonly { readonly cells: readonly number[]; readonly width?: number }[];
  readonly routes?: readonly { readonly group: string; readonly points?: readonly (readonly number[])[] }[];
  readonly burgs: readonly { readonly i?: number; readonly x?: number; readonly y?: number; readonly name?: string }[];
}

const SEA = 20;
const COLOURS = ['#26323b', '#a89a6c', '#8a8a6c', '#8f8d5a', '#7f8a5b', '#6f8a52', '#54784a', '#4c7a42', '#3f6a47', '#445a3c', '#7a7364', '#aab8bd', '#3c6552'];
const SOFT = { min: 0.6, max: 14 };

export class WorldMap {
  public readonly element = document.createElement('canvas');
  private readonly context = this.element.getContext('2d')!;
  private land: HTMLCanvasElement | null = null;
  private size = { width: 1, height: 1 };
  private view = { x: 0, y: 0, scale: 1 };
  private overview: Overview | null = null;
  private places = new Map<string, { x: number; y: number }>();
  private chosen: string | null = null;
  private rumour: Rumour | null = null;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private asked = false;

  public constructor(private readonly host: HTMLElement, private readonly onTown: (id: string) => void) {
    this.element.className = 'stage-canvas map-canvas';
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', 'Map of the simulated towns. The list of towns is in the Town panel.');
    host.append(this.element);
    new ResizeObserver(() => this.draw()).observe(host);
    this.listen();
  }

  public setWorld(map: Record<string, unknown>, size: { readonly width: number; readonly height: number }, towns: readonly { readonly id: string; readonly x: number; readonly y: number }[]): void {
    this.size = size;
    this.places = new Map(towns.map(({ id, x, y }) => [id, { x, y }]));
    this.land = paintLand(map.pack as Pack, size);
  }

  /** Brings the simulated towns into view. */
  public frame(overview: Overview): void {
    this.overview = overview;
    const at = overview.towns.flatMap((t) => this.places.get(t.id) ?? []);
    const [x0, x1] = [Math.min(...at.map((p) => p.x)), Math.max(...at.map((p) => p.x))];
    const [y0, y1] = [Math.min(...at.map((p) => p.y)), Math.max(...at.map((p) => p.y))];
    const { width, height } = this.host.getBoundingClientRect();
    const scale = Math.min(SOFT.max, Math.max(SOFT.min, Math.min(Math.max(1, width) / ((x1 - x0) * 1.35 + 24), Math.max(1, height) / ((y1 - y0) * 1.35 + 24))));
    this.view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale };
    this.draw();
  }

  public update(overview: Overview, chosen: string | null, rumour: Rumour | null): void {
    Object.assign(this, { overview, chosen, rumour });
    this.draw();
  }

  public zoom(by: number): void {
    this.view.scale = Math.min(SOFT.max, Math.max(SOFT.min * 0.4, this.view.scale * by));
    this.draw();
  }

  private draw(): void {
    if (this.asked) return;
    this.asked = true;
    requestAnimationFrame(() => {
      this.asked = false;
      this.paint();
    });
  }

  private toScreen({ x, y }: { x: number; y: number }, width: number, height: number): [number, number] {
    return [(x - this.view.x) * this.view.scale + width / 2, (y - this.view.y) * this.view.scale + height / 2];
  }

  private paint(): void {
    const { width, height } = this.host.getBoundingClientRect();
    if (width < 1 || !this.land || !this.overview) return;
    const ratio = Math.min(2, devicePixelRatio);
    if (this.element.width !== Math.round(width * ratio) || this.element.height !== Math.round(height * ratio)) Object.assign(this.element, { width: Math.round(width * ratio), height: Math.round(height * ratio) });
    const c = this.context;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.fillStyle = COLOURS[0];
    c.fillRect(0, 0, width, height);
    const [left, top] = this.toScreen({ x: 0, y: 0 }, width, height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(this.land, left, top, this.size.width * this.view.scale, this.size.height * this.view.scale);
    this.paintRoads(c, width, height);
    this.paintTowns(c, width, height);
  }

  private paintRoads(c: CanvasRenderingContext2D, width: number, height: number): void {
    const { routes, caravans, journeys, date } = this.overview!;
    for (const route of routes) {
      const from = this.places.get(route.settlementId);
      if (!from || !route.path) continue;
      c.beginPath();
      route.path.points.forEach(([x, y], i) => c[i === 0 ? 'moveTo' : 'lineTo'](...this.toScreen({ x, y }, width, height)));
      c.strokeStyle = route.bandits > 0 ? '#f08a7e' : 'rgb(237 234 228 / 0.5)';
      c.lineWidth = route.bandits > 0 ? 2.5 : 1.5;
      c.setLineDash(route.mode === 'sea' ? [5, 5] : []);
      c.stroke();
    }
    c.setLineDash([]);
    const between = (from: string, to: string, share: number): [number, number] | null => {
      const [a, b] = [this.places.get(from), this.places.get(to)];
      return a && b ? this.toScreen({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }, width, height) : null;
    };
    const share = (d: number, a: number): number => Math.min(0.95, Math.max(0.05, (date.day - d) / Math.max(1, a - d)));
    c.fillStyle = '#edeae4';
    for (const { fromId, toId, departDay, arriveDay } of caravans) {
      const at = between(fromId, toId, share(departDay, arriveDay));
      if (at) c.fillRect(at[0] - 3, at[1] - 3, 6, 6);
    }
    c.fillStyle = '#8fc1d4';
    for (const j of journeys) {
      const at = between(j.originId, j.destinationId, share(j.departDay, j.arriveDay));
      if (!at) continue;
      c.beginPath();
      c.arc(at[0], at[1], 3, 0, Math.PI * 2);
      c.fill();
    }
    if (!this.rumour) return;
    // From where it is told to where it is on its way.
    c.strokeStyle = '#e3a857';
    c.lineWidth = 2;
    c.setLineDash([3, 4]);
    const [origin] = this.rumour.towns;
    for (const to of [...this.rumour.towns.slice(1), ...this.rumour.heading.map((x) => x.to)]) {
      const [a, b] = [this.places.get(origin), this.places.get(to)];
      if (!a || !b) continue;
      c.beginPath();
      c.moveTo(...this.toScreen(a, width, height));
      c.lineTo(...this.toScreen(b, width, height));
      c.stroke();
    }
    c.setLineDash([]);
  }

  private paintTowns(c: CanvasRenderingContext2D, width: number, height: number): void {
    const { towns } = this.overview!;
    c.textAlign = 'center';
    c.font = '600 12.5px ui-sans-serif, system-ui, "Segoe UI", sans-serif';
    c.lineJoin = 'round';
    const taken: [number, number, number][] = [];
    for (const town of [...towns].sort((a, b) => Number(b.id === this.chosen) - Number(a.id === this.chosen) || b.population - a.population)) {
      const place = this.places.get(town.id);
      if (!place) continue;
      const [x, y] = this.toScreen(place, width, height);
      const radius = 4 + Math.sqrt(town.population) / 22;
      const told = this.rumour?.towns.includes(town.id);
      c.beginPath();
      c.arc(x, y, radius, 0, Math.PI * 2);
      c.fillStyle = told ? '#e3a857' : town.foodSecurity < 0.9 ? '#f08a7e' : '#edeae4';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#161718';
      c.stroke();
      if (town.id === this.chosen) {
        c.beginPath();
        c.arc(x, y, radius + 4, 0, Math.PI * 2);
        c.strokeStyle = '#8fc1d4';
        c.lineWidth = 2.5;
        c.stroke();
      }
      if (town.plots > 0) {
        c.beginPath();
        c.arc(x + radius, y - radius, 4.5, 0, Math.PI * 2);
        c.fillStyle = '#f08a7e';
        c.fill();
        c.strokeStyle = '#161718';
        c.lineWidth = 1.5;
        c.stroke();
      }
      const half = c.measureText(town.name).width / 2;
      if (taken.some(([tx, ty, th]) => Math.abs(tx - x) < th + half + 6 && Math.abs(ty - y) < 16)) continue;
      taken.push([x, y, half]);
      c.lineWidth = 4;
      c.strokeStyle = 'rgb(22 23 24 / 0.85)';
      c.strokeText(town.name, x, y + radius + 15);
      c.fillStyle = '#edeae4';
      c.fillText(town.name, x, y + radius + 15);
    }
  }

  private listen(): void {
    const { element, fingers } = this;
    const spot = (e: PointerEvent): { x: number; y: number } => ({ x: e.offsetX, y: e.offsetY });
    element.addEventListener('pointerdown', (e) => {
      element.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, spot(e));
      if (fingers.size === 1) this.moved = 0;
    });
    element.addEventListener('pointermove', (e) => {
      const before = fingers.get(e.pointerId);
      if (!before) return;
      const now = spot(e);
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) this.view.scale = Math.min(SOFT.max, Math.max(SOFT.min * 0.4, this.view.scale * (Math.hypot(now.x - other.x, now.y - other.y) / Math.max(20, Math.hypot(before.x - other.x, before.y - other.y)))));
      const part = other ? 0.5 : 1;
      this.view.x -= ((now.x - before.x) / this.view.scale) * part;
      this.view.y -= ((now.y - before.y) / this.view.scale) * part;
      this.moved += Math.hypot(now.x - before.x, now.y - before.y);
      fingers.set(e.pointerId, now);
      this.draw();
    });
    const lift = (e: PointerEvent): void => {
      const at = fingers.get(e.pointerId);
      fingers.delete(e.pointerId);
      if (at && e.type === 'pointerup' && fingers.size === 0 && this.moved < 7) this.tap(at);
    };
    element.addEventListener('pointerup', lift);
    element.addEventListener('pointercancel', lift);
    element.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { width, height } = this.host.getBoundingClientRect();
      const [dx, dy] = [e.offsetX - width / 2, e.offsetY - height / 2];
      const before = this.view.scale;
      this.zoom(Math.exp(-e.deltaY * 0.0015));
      this.view.x += dx / before - dx / this.view.scale;
      this.view.y += dy / before - dy / this.view.scale;
    }, { passive: false });
  }

  private tap(at: { x: number; y: number }): void {
    const { width, height } = this.host.getBoundingClientRect();
    let best: { id: string; far: number } | null = null;
    for (const { id } of this.overview?.towns ?? []) {
      const place = this.places.get(id);
      if (!place) continue;
      const [x, y] = this.toScreen(place, width, height);
      const far = Math.hypot(x - at.x, y - at.y);
      if (far < 32 && (!best || far < best.far)) best = { id, far };
    }
    if (best) this.onTown(best.id);
  }
}

/** Painted once, as the land does not change. */
function paintLand(pack: Pack, { width, height }: { readonly width: number; readonly height: number }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const scale = Math.min(2, 4096 / Math.max(width, height));
  Object.assign(canvas, { width: Math.round(width * scale), height: Math.round(height * scale) });
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  c.lineWidth = 0.7;
  const outline = (cell: Cell): void => {
    c.beginPath();
    cell.v.forEach((v, i) => {
      const point = pack.vertices[v]?.p;
      if (point) c[i === 0 ? 'moveTo' : 'lineTo'](point[0], point[1]);
    });
    c.closePath();
  };
  for (const cell of pack.cells) {
    if (!cell.v) continue;
    outline(cell);
    const lift = cell.h < SEA ? -((SEA - cell.h) / SEA) * 0.16 : Math.min(0.34, ((cell.h - SEA) / 80) * 0.6);
    c.fillStyle = shade(cell.h < SEA ? '#31434f' : COLOURS[cell.biome] ?? '#6d765a', lift);
    c.strokeStyle = c.fillStyle;
    c.fill();
    c.stroke();
  }
  // Borders lie on the edges that cells of two states share.
  const edges = new Map<string, number>();
  c.strokeStyle = 'rgb(237 234 228 / 0.42)';
  c.lineWidth = 1.1;
  c.beginPath();
  for (const cell of pack.cells) {
    if (!cell.v || cell.h < SEA) continue;
    cell.v.forEach((a, i) => {
      const b = cell.v[(i + 1) % cell.v.length];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const other = edges.get(key);
      const [p, q] = [pack.vertices[a]?.p, pack.vertices[b]?.p];
      if (other !== undefined && other !== cell.state && p && q) {
        c.moveTo(p[0], p[1]);
        c.lineTo(q[0], q[1]);
      }
      edges.set(key, cell.state);
    });
  }
  c.stroke();
  return canvas;
}

function shade(hex: string, by: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = by > 0 ? 235 : 0;
  const mix = (v: number): number => Math.round(v + (to - v) * Math.abs(by));
  return `rgb(${mix(n >> 16)} ${mix((n >> 8) & 255)} ${mix(n & 255)})`;
}
