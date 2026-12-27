import { sorted } from '../numeric/collections';
import { distance, round, sum } from '../numeric/python';
import type { Point, RouteMode } from './connectivity';
import { pathTo, shortestTree, type Graph, type Key, type Tree } from './graph';
import type { WorldModel } from './model';
import type { Settings, TownRecord } from './types';

/** A way between two towns. */
export interface TravelPath {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly mode: RouteMode | 'mixed' | 'off-road';
  readonly days: number;
  readonly distance: number;
  readonly unit: string;
  readonly points: readonly Point[];
  readonly sourceRouteIds: readonly number[];
}

export function reversePath(path: TravelPath): TravelPath {
  return { ...path, fromId: path.toId, toId: path.fromId, points: [...path.points].reverse() };
}

const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1];

/** Shortest travel time through the cells of the map. Land and sea meet only at ports. */
export class RoutePlanner {
  private readonly graph: Graph = new Map();
  private readonly trees = new Map<Key, Tree>();
  private readonly cells: Settings[];
  private readonly perUnit: number;
  private overland: Graph | null = null;
  private readonly overlandTrees = new Map<Key, Tree>();

  public constructor(
    private readonly model: WorldModel,
    private readonly config: Settings
  ) {
    const { connectivity, audit, document } = model;
    this.cells = document.pack.cells;
    this.perUnit = ['km', 'kilometer', 'kilometers'].includes(connectivity.distanceUnit.toLowerCase()) ? 1.609344 : 1;
    const speeds = [['land', connectivity.landGraph, config.milesPerDay], ['sea', connectivity.seaGraph, config.shipMilesPerDay]] as const;
    for (const [mode, graph, speed] of speeds) {
      for (const [cell, edges] of graph) {
        const own = new Map<Key, number>();
        for (const [next, far] of edges) {
          own.set(`${mode}|${next}`, ((far * connectivity.distanceScale) / (speed * this.perUnit)) * this.slope(mode, cell, next));
        }
        this.graph.set(`${mode}|${cell}`, own);
      }
    }
    const transfer = config.portTransferDays ?? 0.25;
    for (const town of audit.settlements) {
      const land = `land|${town.cell}`;
      const sea = `sea|${town.cell}`;
      const harbour = this.graph.get(sea);
      if (!town.port || !harbour) continue;
      if (!this.graph.has(land)) this.graph.set(land, new Map());
      this.graph.get(land)?.set(sea, transfer);
      harbour.set(land, transfer);
    }
  }

  private slope(mode: RouteMode, a: Key, b: Key): number {
    if (mode !== 'land' || typeof a !== 'number' || typeof b !== 'number' || !this.cells[a] || !this.cells[b]) return 1;
    const heights = [this.cells[a].h ?? 0, this.cells[b].h ?? 0];
    const low = Math.min(...heights);
    const high = Math.max(...heights);
    return 1 + Math.max(0, high - Math.max(low, this.config.mountainHeight ?? 60)) * (this.config.mountainPenalty ?? 0.012);
  }

  public route(a: TownRecord, b: TownRecord, { offRoad = false } = {}): TravelPath | null {
    const { connectivity } = this.model;
    const start = `land|${a.cell}`;
    const end = `land|${b.cell}`;
    let tree = this.trees.get(start);
    if (!tree) this.trees.set(start, (tree = shortestTree(this.graph, start)));
    let days = tree.distances.get(end);
    let mode: TravelPath['mode'];
    let sourceRouteIds: number[] = [];
    let points: Point[];
    if (days === undefined) {
      const across = offRoad ? this.acrossCountry(a.cell, b.cell) : null;
      if (!across) return null;
      [days] = across;
      mode = 'off-road';
      points = across[1].map((cell) => this.cells[cell as number].p as Point);
    } else {
      const nodes = pathTo(tree.previous, start, end).map((key) => {
        const cut = String(key).indexOf('|');
        return { mode: String(key).slice(0, cut) as RouteMode, cell: String(key).slice(cut + 1) };
      });
      points = nodes.map(({ cell }) => this.positionOf(cell)).filter((p): p is Point => p !== undefined);
      const modes = new Set<RouteMode>();
      const sources = new Set<number>();
      for (let i = 1; i < nodes.length; i += 1) {
        if (nodes[i - 1].mode !== nodes[i].mode) continue;
        modes.add(nodes[i].mode);
        sources.add(connectivity.edgeSources.get(`${nodes[i].mode}|${nodes[i - 1].cell}|${nodes[i].cell}`) as number);
      }
      mode = modes.size > 1 ? 'mixed' : ([...modes][0] ?? 'land');
      sourceRouteIds = sorted(sources);
    }
    const all: Point[] = [[a.x, a.y], ...points, [b.x, b.y]];
    const line = all.filter((p, i) => i === 0 || !same(p, all[i - 1]));
    const far = sum(line.slice(1).map((p, i) => distance(line[i], p))) * connectivity.distanceScale;
    return {
      id: `travel:${sorted([String(a.sourceId), String(b.sourceId)]).join(':')}`,
      fromId: a.id,
      toId: b.id,
      mode,
      days: Math.max(1, Math.ceil(days)),
      distance: round(far, 2),
      unit: connectivity.distanceUnit,
      points: line.map((p): Point => [p[0], p[1]]),
      sourceRouteIds
    };
  }

  private positionOf(cell: string): Point | undefined {
    const { cellPositions } = this.model.connectivity;
    return cellPositions.get(Number(cell)) ?? cellPositions.get(cell);
  }

  /** Off the roads only where neighbouring dry cells form an unbroken way. */
  private acrossCountry(start: number, end: number): [number, Key[]] | null {
    if (!this.overland) {
      const { distanceScale } = this.model.connectivity;
      const dry = new Map(this.cells.filter((c) => (c.h ?? 0) >= 20 && c.p).map((c) => [c.i as number, c]));
      const pace = (distanceScale * this.config.offRoadFactor) / (this.config.milesPerDay * this.perUnit);
      this.overland = new Map();
      for (const [i, cell] of dry) {
        const edges = new Map<Key, number>();
        for (const j of cell.c ?? []) {
          const other = dry.get(j);
          if (other) edges.set(j, distance(cell.p, other.p) * pace * this.slope('land', i, j));
        }
        this.overland.set(i, edges);
      }
    }
    if (!this.overland.has(start) || !this.overland.has(end)) return null;
    let tree = this.overlandTrees.get(start);
    if (!tree) this.overlandTrees.set(start, (tree = shortestTree(this.overland, start)));
    const days = tree.distances.get(end);
    return days === undefined ? null : [days, pathTo(tree.previous, start, end)];
  }
}

/** Every way between the towns that can be walked within the longest journey. */
export function buildRoutes(model: WorldModel, settlementIds: readonly string[], config: Settings): TravelPath[] {
  const planner = new RoutePlanner(model, { ...config, milesPerDay: config.walkingMilesPerDay });
  const towns = sorted(settlementIds).map((id) => model.towns.get(id) as TownRecord);
  const routes: TravelPath[] = [];
  towns.forEach((town, index) => {
    for (const other of towns.slice(index + 1)) {
      const path = planner.route(town, other);
      if (path && path.days <= config.maxDays) routes.push(path);
    }
  });
  return routes;
}
