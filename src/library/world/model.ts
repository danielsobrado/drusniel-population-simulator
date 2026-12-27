import { SimulatorError } from '../errors';
import { indexBy } from '../numeric/collections';
import { auditWorld } from './audit';
import type { AzgaarDocument, AzgaarSource } from './azgaar';
import { allocateNamedPeople, type NamedBudget } from './budget';
import { connectTowns, type Connectivity } from './connectivity';
import { selectPilot, type Pilot } from './pilot';
import type { SimulatorConfig, TownRecord, WorldAudit } from './types';

/** A map, read once and shared by every scenario. Nothing changes it. */
export interface WorldModel {
  readonly config: SimulatorConfig;
  readonly document: AzgaarDocument;
  readonly audit: WorldAudit;
  readonly connectivity: Connectivity;
  readonly budget: NamedBudget;
  /** Three towns for a first scenario; null when the map has none that fit. */
  readonly pilot: Pilot | null;
  readonly towns: ReadonlyMap<string, TownRecord>;
  /** How many named people each town has. */
  readonly named: ReadonlyMap<string, number>;
}

export function buildWorld(source: AzgaarSource, config: SimulatorConfig): WorldModel {
  const audit = auditWorld(source, config.world);
  const connectivity = connectTowns(audit, source.document.pack.routes, config.world.connectivity);
  const budget = allocateNamedPeople(audit.settlements, config.npc);
  let pilot: Pilot | null = null;
  try {
    pilot = selectPilot(audit, connectivity, budget, config.pilot);
  } catch (error) {
    if (!(error instanceof SimulatorError)) throw error;
  }
  return {
    config,
    document: source.document,
    audit,
    connectivity,
    budget,
    pilot,
    towns: indexBy(audit.settlements, (s) => s.id),
    named: new Map(budget.allocations.map((a) => [a.settlementId, a.npcs]))
  };
}
