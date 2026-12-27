/** The files the Drusniel game loads on approach to a town: an index, and one document with everybody of each town. */
import { CAMP } from '../economy/bandits';
import { BLAMED } from '../history/recorder';
import { countBy, sortBy } from '../numeric/collections';
import { sumOf } from '../numeric/python';
import { isAvenger, watchOf } from '../simulation/reckoning';
import { readyRules } from '../simulation/rules';
import type { Simulation } from '../simulation/session';
import { baselineState } from '../simulation/engine';
import { delvedTowns } from '../simulation/scope';
import type { Business, Person, SettlementState } from '../simulation/types';
import { tell } from '../story/writer';
import type { WorldModel } from '../world/model';

export const GAME_EXPORT_SCHEMA = 'drusniel-world-sim-game-export';
export const TOWN_NEEDS_SCHEMA = 'drusniel-world-sim-town-needs';
const VERSION = 1;
/** Who is seen in the streets: outlaws are out on the road, and prisoners locked up. */
const IN_TOWN = ['trader', 'worker', 'retired', 'unemployed', 'child'];
const TIERS = ['major', 'standard', 'basic'];

export interface GameExport {
  readonly index: Record<string, unknown>;
  /** By file name, relative to the index. */
  readonly files: Readonly<Record<string, Record<string, unknown>>>;
}

function resident(sim: Simulation, person: Person, businesses: ReadonlyMap<string, Business>): Record<string, unknown> & { id: string; tier: string; role: string } {
  const context = sim.stories.of(person.id);
  const work = businesses.get(person.businessId ?? '');
  const view = context.traveller;
  return {
    id: person.id,
    name: person.name,
    family: person.family,
    sex: person.sex,
    age: context.identity.age,
    role: person.role,
    profession: person.profession ?? (person.traderId ? 'caravan master' : null),
    tier: context.tier,
    identity: person.identity,
    upbringing: person.upbringing,
    householdId: person.householdId,
    home: context.household?.homeId ?? null,
    workplace: work ? { id: work.id, name: work.name, kind: work.kind, sector: work.sector } : null,
    mood: context.outlook.mood,
    hooks: context.hooks.slice(0, 3).map((h) => h.text),
    introduction: { text: tell('self', context), model: 'draft writer' },
    biography: null,
    ...(view ? { regard: view.kind, greeting: tell('greeting', context) } : {}),
    ...(isAvenger(person) ? { avenger: true } : {})
  };
}

/** The same for the same state. */
export function exportGame(sim: Simulation): GameExport {
  const { state } = sim;
  const rules = readyRules(sim.rules);
  const header = {
    schema: GAME_EXPORT_SCHEMA, version: VERSION, mapId: state.world.mapId, sourceFingerprint: state.world.sourceFingerprint,
    scenarioId: sim.id, scenarioName: sim.name, date: state.date.label, day: state.date.day, stateChecksum: sim.checksum
  };
  const blamed = sim.history.query({ kinds: [BLAMED] });
  const camps = new Map(state.trade.routes.filter((r) => r.lair === CAMP).map((r) => [r.settlementId, r.id]));
  const files: Record<string, Record<string, unknown>> = {};
  const settlements = state.settlements.map((s) => {
    const businesses = new Map(s.society.businesses.map((b) => [b.id, b]));
    const people = state.cast.people.filter((p) => p.alive && !p.journeyId && p.settlementId === s.settlementId && IN_TOWN.includes(p.role));
    const residents = sortBy(people.map((p) => resident(sim, p, businesses)), (r) => [TIERS.indexOf(r.tier), IN_TOWN.indexOf(r.role), r.id]);
    const camp = camps.get(s.settlementId);
    // Who has been there longest comes first, as the band's chief. Null: the town has no camp of its own.
    const band = camp ? sortBy(state.cast.people.filter((p) => p.alive && p.role === 'outlaw' && p.routeId === camp), (p) => [isAvenger(p), Number(p.id.split(':').at(-1))]) : null;
    const guards = watchOf(s, state, blamed, rules);
    const file = `settlements/${s.sourceId}.json`;
    files[file] = {
      ...header, settlementId: s.settlementId, sourceId: s.sourceId, name: s.name, population: s.population, identity: s.identity,
      infrastructure: s.infrastructure, residents, ...(guards ? { guards } : {}), outlaws: band?.map((p) => resident(sim, p, businesses)) ?? null
    };
    return { settlementId: s.settlementId, sourceId: s.sourceId, name: s.name, population: s.population, residents: residents.length, file };
  });
  return { index: { ...header, settlements }, files };
}

/** What a town has to hold, for a game to build it: people, dwellings by type and businesses by kind. Never where. */
export interface TownNeeds {
  readonly population: number;
  readonly households: number;
  readonly dwellings: Readonly<Record<string, number>>;
  readonly businesses: Readonly<Record<string, number>>;
}

export const townNeeds = (town: SettlementState): TownNeeds => ({
  population: town.population,
  households: sumOf(town.society.households, (g) => g.households),
  dwellings: Object.fromEntries(town.society.housing.filter((h) => h.buildings).map((h) => [h.type, h.buildings])),
  businesses: Object.fromEntries(sortBy(countBy(town.society.businesses, (b) => b.kind), ([kind]) => kind))
});

/** The needs at the start of every town that lives in the rock or keeps a hold there, by burg. */
export function undergroundTowns(world: WorldModel, { seed, startYear }: { seed: number; startYear?: number }): Record<string, unknown> {
  const regions = delvedTowns(world);
  const state = baselineState(world, { scenarioId: 'town-needs', settlementIds: [...regions.keys()], seed, startYear });
  return {
    schema: TOWN_NEEDS_SCHEMA, version: VERSION, mapId: state.world.mapId, sourceFingerprint: state.world.sourceFingerprint, date: state.date.label,
    towns: Object.fromEntries(sortBy(state.settlements, (s) => s.sourceId).map((s) => [String(s.sourceId), { name: s.name, region: regions.get(s.settlementId), ...townNeeds(s) }]))
  };
}
