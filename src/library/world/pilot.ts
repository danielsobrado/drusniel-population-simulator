/** Picks three towns joined by roads that between them mine, farm and trade: a good first scenario. */
import { SimulatorError } from '../errors';
import { compareKeys, type SortKey } from '../numeric/collections';
import { round, sumOf } from '../numeric/python';
import type { NamedBudget } from './budget';
import type { Connectivity } from './connectivity';
import { shortestTree, type Key } from './graph';
import type { Settings, TownRecord, WorldAudit } from './types';

export interface PilotRole {
  readonly role: string;
  readonly roleLabel: string;
  readonly settlementId: string;
  readonly sourceId: number;
  readonly name: string;
  readonly npcs: number;
  readonly evidence: readonly { readonly kind: string; readonly detail: string }[];
}

export interface Pilot {
  readonly mode: 'pinned' | 'search';
  readonly roles: readonly PilotRole[];
  readonly pairwiseRoutes: readonly { readonly from: string; readonly to: string; readonly distancePx: number | null; readonly distance: number | null }[];
  readonly totalNpcs: number;
  readonly warnings: readonly string[];
}

interface Pick {
  readonly town: TownRecord;
  readonly evidence: { kind: string; detail: string; weight: number }[];
  readonly score: number;
}

function pickOf(town: TownRecord, role: Settings): Pick {
  const { economy } = town;
  const evidence: Pick['evidence'] = [];
  if (role.marketCenter && economy.marketCenter) {
    evidence.push({ kind: 'market-center', detail: `Azgaar market ${economy.marketId} is centred here`, weight: 3 });
    if (town.port) evidence.push({ kind: 'port', detail: 'Port burg', weight: 1 });
    if (town.capital) evidence.push({ kind: 'capital', detail: 'State capital', weight: 1 });
  }
  const tags: string[] = role.extractedGoodTags ?? [];
  for (const good of economy.extractedGoods) {
    if (good.tags.some((t) => tags.includes(t))) evidence.push({ kind: 'extracts', detail: `Extracts ${good.name}`, weight: 3 });
  }
  for (const good of economy.craftedGoods) {
    if ((role.craftedGoods ?? []).includes(good.name)) evidence.push({ kind: 'crafts', detail: `Crafts ${good.name}`, weight: 1 });
  }
  return { town, evidence, score: sumOf(evidence, (e) => e.weight) };
}

export function selectPilot(audit: WorldAudit, connectivity: Connectivity, budget: NamedBudget, config: Settings): Pilot {
  const { roles, constraints } = config;
  const named = new Map(budget.allocations.map((a) => [a.settlementId, a.npcs]));
  const trees = new Map<number, Map<Key, number>>();
  const distance = (a: TownRecord, b: TownRecord): number => {
    if (!connectivity.landGraph.has(a.cell) || !connectivity.landGraph.has(b.cell)) return Infinity;
    let tree = trees.get(a.cell);
    if (!tree) trees.set(a.cell, (tree = shortestTree(connectivity.landGraph, a.cell).distances));
    return tree.get(b.cell) ?? Infinity;
  };
  const target = constraints.npcBudgetTarget;
  const evaluate = (picks: Pick[]) => {
    const [r, f, t] = picks;
    const pairs = [[t, r], [t, f], [r, f]].map(([a, b]) => ({ a, b, px: distance(a.town, b.town) }));
    const npcs = sumOf(picks, (p) => named.get(p.town.id) ?? 0);
    const withinTarget = target.min <= npcs && npcs <= target.max;
    const rank: SortKey = [
      !withinTarget,
      -new Set(picks.map((p) => p.town.class)).size,
      -Math.min(...picks.map((p) => p.score)),
      sumOf(pairs, (p) => p.px),
      picks.map((p) => p.town.sourceId)
    ];
    return { picks, pairs, npcs, withinTarget, rank, connected: pairs.every((p) => p.px <= constraints.maxRouteDistance) };
  };
  const pinned: number[] = config.pinnedSourceIds ?? [];
  let best: ReturnType<typeof evaluate> | null = null;
  if (pinned.length > 0) {
    if (pinned.length !== roles.length) throw new SimulatorError('invalid_config', 'pinnedSourceIds must list one settlement per role');
    best = evaluate(pinned.map((sourceId, i) => {
      const town = audit.settlements.find((s) => s.sourceId === sourceId);
      if (!town) throw new SimulatorError('invalid_config', `Pinned pilot settlement ${sourceId} is not a valid settlement`);
      return pickOf(town, roles[i]);
    }));
  } else {
    const [resource, food, trade] = roles.map((role: Settings) =>
      audit.settlements.map((s) => pickOf(s, role)).filter((p) => p.evidence.length > 0));
    for (const t of trade) {
      for (const r of resource) {
        if (r.town === t.town || distance(t.town, r.town) > constraints.maxRouteDistance) continue;
        for (const f of food) {
          if (f.town === t.town || f.town === r.town || distance(t.town, f.town) > constraints.maxRouteDistance) continue;
          const triple = evaluate([r, f, t]);
          if (constraints.requireRoadConnection && !triple.connected) continue;
          if (!best || compareKeys(triple.rank, best.rank) < 0) best = triple;
        }
      }
    }
  }
  if (!best) throw new SimulatorError('no_pilot', 'No three towns joined by roads satisfy the pilot roles');
  const warnings: string[] = [];
  if (best.pairs.some((p) => !Number.isFinite(p.px))) warnings.push('Pilot settlements are not all joined by imported roads or trails.');
  if (!best.withinTarget) {
    warnings.push(`Pilot holds ${best.npcs} NPCs under the configured target, outside the ${target.min}-${target.max} aim.`);
  }
  best.picks.forEach((pick, i) => {
    if (pick.evidence.length === 0) warnings.push(`${pick.town.name} shows no source evidence for the ${roles[i].id} role.`);
  });
  const finite = (value: number, digits: number): number | null => (Number.isFinite(value) ? round(value, digits) : null);
  return {
    mode: pinned.length > 0 ? 'pinned' : 'search',
    roles: best.picks.map((pick, i): PilotRole => ({
      role: roles[i].id,
      roleLabel: roles[i].label,
      settlementId: pick.town.id,
      sourceId: pick.town.sourceId,
      name: pick.town.name,
      npcs: named.get(pick.town.id) ?? 0,
      evidence: pick.evidence.map(({ kind, detail }) => ({ kind, detail }))
    })),
    pairwiseRoutes: best.pairs.map((p) => ({
      from: p.a.town.id,
      to: p.b.town.id,
      distancePx: finite(p.px, 2),
      distance: finite(p.px * connectivity.distanceScale, 1)
    })),
    totalNpcs: best.npcs,
    warnings
  };
}
