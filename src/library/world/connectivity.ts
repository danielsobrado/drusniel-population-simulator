/**
 * The network of towns, from the routes of the map. A route point carries the cell that it crosses, so a route
 * passes through a town exactly when it crosses the town's cell. Being near is reported apart and never counts
 * as being connected.
 */
import { indexBy, sortBy, sorted } from '../numeric/collections';
import { count, hypot, round, sumOf } from '../numeric/python';
import type { Graph, Key } from './graph';
import type { Settings, TownRecord, WorldAudit } from './types';

export type RouteMode = 'land' | 'sea';
export type Point = readonly [number, number];

export interface RouteLink {
  readonly settlementId: string;
  readonly routeId: number;
  readonly group: string;
  readonly lengthPx: number;
}

export interface MapRoute {
  readonly routeId: number;
  readonly group: string;
  readonly mode: RouteMode;
  readonly lengthPx: number;
  readonly length: number;
  readonly settlementIds: readonly string[];
  readonly coordinateMatches: number;
  readonly points: readonly Point[];
}

export interface TownLinks {
  readonly settlementId: string;
  readonly roadComponentId: string | null;
  readonly roadConnected: boolean;
  readonly onLandRoute: boolean;
  readonly roadLinks: readonly RouteLink[];
  readonly seaLinks: readonly RouteLink[];
  readonly nearby: readonly {
    readonly settlementId: string;
    readonly distancePx: number;
    readonly distance: number;
    readonly sameRoadComponent: boolean;
  }[];
}

export interface Connectivity {
  readonly distanceUnit: string;
  readonly distanceScale: number;
  readonly landGraph: Graph;
  readonly seaGraph: Graph;
  /** Which route an edge belongs to, by `mode|from|to`. */
  readonly edgeSources: Map<string, number>;
  readonly cellPositions: Map<Key, Point>;
  readonly settlements: readonly TownLinks[];
  readonly components: readonly { readonly id: string; readonly settlementIds: string[]; readonly size: number; readonly population: number }[];
  readonly routes: readonly MapRoute[];
  readonly unresolvedRoutes: readonly { readonly routeId: number; readonly group: string; readonly settlementIds: string[]; readonly reason: string }[];
  readonly summary: Settings;
}

const isPoint = (point: unknown): point is number[] =>
  Array.isArray(point) && point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);

function addEdge(graph: Graph, a: Key, b: Key, length: number): void {
  if (a === b) return;
  for (const [from, to] of [[a, b], [b, a]]) {
    let edges = graph.get(from);
    if (!edges) graph.set(from, (edges = new Map()));
    const known = edges.get(to);
    if (known === undefined || length < known) edges.set(to, length);
  }
}

interface Stop {
  readonly settlementId: string;
  readonly along: number;
}

export function connectTowns(audit: WorldAudit, routes: readonly unknown[] | null | undefined, config: Settings): Connectivity {
  const scale = audit.sourceSettings.distanceScale;
  const { settlements } = audit;
  const byCell = indexBy(settlements, (s): Key => s.cell);
  const cellPositions = new Map<Key, Point>();
  const landGraph: Graph = new Map();
  const seaGraph: Graph = new Map();
  const edgeSources = new Map<string, number>();
  const links = { land: new Map<string, RouteLink[]>(), sea: new Map<string, RouteLink[]>() };
  const records: MapRoute[] = [];
  const unresolved: { routeId: number; group: string; settlementIds: string[]; reason: string }[] = [];

  const nodeOf = (point: number[]): [Key, boolean] => {
    if (Number.isInteger(point[2])) return [point[2], false];
    const near = settlements.find((s) => hypot(s.x - point[0], s.y - point[1]) <= config.coordinateTolerance);
    return near ? [near.cell, true] : [`xy:${point[0]},${point[1]}`, false];
  };

  const trace = (points: unknown[]): { stops: Stop[]; segments: [Key, Key, number][]; length: number; guessed: number } => {
    const stops: Stop[] = [];
    const segments: [Key, Key, number][] = [];
    let along = 0;
    let guessed = 0;
    let previous: [number[], Key] | null = null;
    for (const point of points) {
      if (!isPoint(point)) continue;
      const [key, byPlace] = nodeOf(point);
      cellPositions.set(key, [point[0], point[1]]);
      if (previous) {
        const length = hypot(point[0] - previous[0][0], point[1] - previous[0][1]);
        along += length;
        segments.push([previous[1], key, length]);
      }
      const town = byCell.get(key);
      if (town && stops[stops.length - 1]?.settlementId !== town.id) {
        stops.push({ settlementId: town.id, along });
        if (byPlace) guessed += 1;
      }
      previous = [point, key];
    }
    return { stops, segments, length: along, guessed };
  };

  const valid = (routes ?? []).filter(
    (r): r is Settings => typeof r === 'object' && r !== null && Number.isInteger((r as Settings).i) && Array.isArray((r as Settings).points)
  );
  for (const route of sortBy(valid, (r) => r.i)) {
    const mode: RouteMode | null = config.landRouteGroups.includes(route.group) ? 'land' : config.seaRouteGroups.includes(route.group) ? 'sea' : null;
    if (!mode) continue;
    const { stops, segments, length, guessed } = trace(route.points);
    const graph = mode === 'land' ? landGraph : seaGraph;
    for (const [a, b, far] of segments) {
      if (a !== b && far < (graph.get(a)?.get(b) ?? Infinity)) {
        edgeSources.set(`${mode}|${a}|${b}`, route.i);
        edgeSources.set(`${mode}|${b}|${a}`, route.i);
      }
      addEdge(graph, a, b, far);
    }
    for (let i = 1; i < stops.length; i += 1) {
      const [a, b] = [stops[i - 1], stops[i]];
      const link = { routeId: route.i, group: route.group, lengthPx: round(b.along - a.along, 2) };
      for (const [from, to] of [[a, b], [b, a]]) {
        const own = links[mode].get(from.settlementId) ?? [];
        own.push({ settlementId: to.settlementId, ...link });
        links[mode].set(from.settlementId, own);
      }
    }
    const settlementIds = stops.map((s) => s.settlementId);
    records.push({
      routeId: route.i,
      group: route.group,
      mode,
      lengthPx: round(length, 2),
      length: round(length * scale, 1),
      settlementIds,
      coordinateMatches: guessed,
      points: route.points.filter(isPoint).map((p: number[]): Point => [round(p[0], 1), round(p[1], 1)])
    });
    if (stops.length < 2) {
      unresolved.push({
        routeId: route.i,
        group: route.group,
        settlementIds,
        reason: stops.length === 0
          ? 'crosses no settlement cell; joins the network only at junctions'
          : 'crosses one settlement cell; other ends meet routes at junctions or stop short'
      });
    }
  }

  // Road components over the cell graph, so that junctions between routes count.
  const componentOf = new Map<Key, number>();
  const components: TownRecord[][] = [];
  for (const { cell } of settlements) {
    if (!landGraph.has(cell) || componentOf.has(cell)) continue;
    const index = components.length;
    componentOf.set(cell, index);
    const queue: Key[] = [cell];
    const members: TownRecord[] = [];
    while (queue.length > 0) {
      const key = queue.pop() as Key;
      const town = byCell.get(key);
      if (town) members.push(town);
      for (const next of landGraph.get(key)?.keys() ?? []) {
        if (componentOf.has(next)) continue;
        componentOf.set(next, index);
        queue.push(next);
      }
    }
    components.push(members);
  }
  const ordered = sortBy(
    components.map((members, index) => ({ index, members: sortBy(members, (s) => s.sourceId) })),
    (c) => [-c.members.length, c.members[0].sourceId]
  );
  const nameOf = new Map(ordered.map((c, rank) => [c.index, `road-${rank + 1}`]));
  const sortLinks = (items?: RouteLink[]): RouteLink[] => sortBy(items ?? [], (l) => [l.settlementId, l.routeId]);

  const perTown = settlements.map((s): TownLinks => {
    const component = componentOf.get(s.cell);
    const near = sortBy(
      settlements.filter((o) => o.id !== s.id).map((town) => ({ town, far: hypot(town.x - s.x, town.y - s.y) })),
      ({ town, far }) => [far, town.id]
    ).slice(0, config.nearbyCount);
    return {
      settlementId: s.id,
      roadComponentId: component === undefined ? null : (nameOf.get(component) as string),
      roadConnected: component !== undefined && components[component].length >= 2,
      onLandRoute: component !== undefined,
      roadLinks: sortLinks(links.land.get(s.id)),
      seaLinks: sortLinks(links.sea.get(s.id)),
      nearby: near.map(({ town, far }) => ({
        settlementId: town.id,
        distancePx: round(far, 2),
        distance: round(far * scale, 1),
        sameRoadComponent: component !== undefined && componentOf.get(town.cell) === component
      }))
    };
  });

  const groups = sorted(new Set(records.map((r) => r.group)));
  return {
    distanceUnit: audit.sourceSettings.distanceUnit,
    distanceScale: scale,
    landGraph,
    seaGraph,
    edgeSources,
    cellPositions,
    settlements: perTown,
    components: ordered.map((c) => ({
      id: nameOf.get(c.index) as string,
      settlementIds: c.members.map((m) => m.id),
      size: c.members.length,
      population: sumOf(c.members, (m) => m.population)
    })),
    routes: records,
    unresolvedRoutes: unresolved,
    summary: {
      landRoutes: count(records, (r) => r.mode === 'land'),
      seaRoutes: count(records, (r) => r.mode === 'sea'),
      routesByGroup: Object.fromEntries(groups.map((g) => [g, count(records, (r) => r.group === g)])),
      roadComponents: ordered.length,
      largestComponentSize: ordered[0]?.members.length ?? 0,
      roadConnectedSettlements: count(perTown, (s) => s.roadConnected),
      isolatedSettlements: count(perTown, (s) => !s.onLandRoute),
      onlyLinkedBySea: count(perTown, (s) => !s.onLandRoute && s.seaLinks.length > 0),
      unresolvedRoutes: unresolved.length,
      coordinateMatches: sumOf(records, (r) => r.coordinateMatches)
    }
  };
}
