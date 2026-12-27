import { sortBy, sorted } from '../numeric/collections';
import { roundHalfUp, sumOf } from '../numeric/python';
import type { AzgaarSource } from './azgaar';
import { cultureId, provinceId, settlementId, stateId } from './ids';
import type { Good, RegionSummary, Settings, TownRecord, WorldAudit } from './types';

const CIVIC_FEATURES = ['citadel', 'walls', 'plaza', 'temple', 'shanty', 'port'];

function number(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'object') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const isRecord = (value: unknown): value is Settings => typeof value === 'object' && value !== null;
const byId = (records: Settings[]): Map<number, Settings> =>
  new Map(sortBy(records, (r) => r.i).map((r) => [r.i, r]));
const active = (records: unknown[]): Settings[] =>
  records.filter(isRecord).filter((r) => (number(r.i) ?? 0) > 0 && !r.removed);

/** First class whose `maxPopulation` the population is below; the last class is unbounded. */
export function classifySettlement(population: number, classes: readonly Settings[]): Settings {
  return classes.find((c) => c.maxPopulation == null || population < c.maxPopulation) ?? classes[classes.length - 1];
}

function whyInvalid(burg: Settings, cells: number): string | null {
  if (typeof burg.name !== 'string' || !burg.name.trim()) return 'missing name';
  if (typeof burg.x !== 'number' || number(burg.x) === null || number(burg.y) === null) return 'non-finite coordinates';
  const population = number(burg.population);
  if (population === null || population < 0) return 'invalid population';
  if (!Number.isInteger(burg.cell) || burg.cell < 0 || burg.cell >= cells) return 'cell out of range';
  return null;
}

function goodsOf(burg: Settings, goods: Map<number, Settings>): { extractedGoods: Good[]; craftedGoods: Good[] } {
  const extracted = new Map<string, Good>();
  const crafted = new Map<string, Good>();
  for (const entry of burg.production ?? []) {
    const good = isRecord(entry) ? goods.get(entry.goodId) : undefined;
    if (!good) continue;
    (entry.recipe?.length ? crafted : extracted).set(good.name, { name: good.name, tags: sorted(good.tags ?? []) });
  }
  const ordered = (found: Map<string, Good>): Good[] => sortBy(found.values(), (g) => [g.name.toLowerCase(), g.name]);
  return { extractedGoods: ordered(extracted), craftedGoods: ordered(crafted) };
}

/** Facts about the towns of a map, in inhabitants and with stable ids. */
export function auditWorld({ identity, document }: AzgaarSource, config: Settings): WorldAudit {
  const { pack, settings, info } = document;
  const rate = Number(settings.populationRate);
  const perPoint = rate * Number(settings.urbanization);
  const classes: Settings[] = config.classification;
  const states = byId(active(pack.states));
  const provinces = byId(active(pack.provinces));
  const cultures = byId(pack.cultures.filter((c: unknown) => isRecord(c) && !c.removed));
  const goods = new Map<number, Settings>((pack.goods ?? []).filter(isRecord).map((g: Settings) => [g.i, g]));
  const markets = new Map<number, Settings>(
    (pack.markets ?? []).filter((m: unknown) => isRecord(m) && (m.centerBurgId ?? 0) > 0).map((m: Settings) => [m.centerBurgId, m])
  );
  const biomes: string[] = document.biomesData?.name ?? [];

  const record = (burg: Settings): TownRecord => {
    const cell: Settings = pack.cells[burg.cell];
    const state = states.get(burg.state);
    const province = provinces.get(cell.province);
    const culture = cultures.get(burg.culture);
    const population = roundHalfUp(Number(burg.population) * perPoint);
    const has = (key: string): boolean => (number(burg[key]) ?? 0) > 0;
    const market = markets.get(burg.i);
    const religion = 'religion' in burg ? burg.religion : cell.religion;
    return {
      id: settlementId(burg.i),
      sourceId: burg.i,
      name: burg.name.trim(),
      x: burg.x,
      y: burg.y,
      cell: burg.cell,
      stateId: state ? stateId(state.i) : null,
      stateName: state ? state.name : 'Neutral lands',
      provinceId: province ? provinceId(province.i) : null,
      provinceName: province ? province.name : null,
      cultureId: culture ? cultureId(culture.i) : null,
      cultureName: culture ? culture.name : null,
      faithId: Number.isInteger(religion) && religion > 0 ? `faith:azgaar:${religion}` : null,
      capital: has('capital'),
      port: has('port'),
      population,
      populationPoints: Number(burg.population),
      class: classifySettlement(population, classes).id,
      azgaarType: burg.type ?? null,
      azgaarGroup: burg.group ?? null,
      civicFeatures: CIVIC_FEATURES.filter(has),
      geography: {
        biome: biomes[cell.biome] ?? null,
        heightIndex: cell.h ?? null,
        coastal: cell.t === 1,
        riverCell: (number(cell.r) ?? 0) > 0,
        feature: cell.f ?? null
      },
      economy: { ...goodsOf(burg, goods), marketCenter: market !== undefined, marketId: market ? market.i : null }
    };
  };

  const invalidRecords: { sourceId: number; name: unknown; reason: string }[] = [];
  let removedCount = 0;
  let settlements: TownRecord[] = [];
  for (const burg of pack.burgs) {
    if (!isRecord(burg) || !((number(burg.i) ?? 0) > 0)) continue; // index 0 is Azgaar's empty placeholder
    if (burg.removed) {
      removedCount += 1;
      continue;
    }
    const reason = whyInvalid(burg, pack.cells.length);
    if (reason) invalidRecords.push({ sourceId: burg.i, name: burg.name ?? null, reason });
    else settlements.push(record(burg));
  }
  settlements = sortBy(settlements, (s) => s.sourceId);

  const summed = <T extends { id: string }>(rows: T[], key: keyof TownRecord): (T & RegionSummary)[] =>
    rows.map((row) => {
      const members = settlements.filter((s) => s[key] === row.id);
      return {
        ...row,
        settlementCount: members.length,
        settlementPopulation: sumOf(members, (s) => s.population)
      } as unknown as T & RegionSummary;
    });
  const named = sumOf(settlements, (s) => s.population);
  let points = 0;
  for (const cell of pack.cells) points += number(cell.pop) ?? 0;
  const rural = roundHalfUp(points * rate);
  const stateRows = summed(
    [...states.values()].map((s) => ({
      id: stateId(s.i),
      sourceId: s.i,
      name: s.name,
      fullName: s.fullName || s.name,
      color: s.color ?? null,
      ruralPopulation: roundHalfUp((number(s.rural) ?? 0) * rate)
    })),
    'stateId'
  );
  const provinceRows = summed(
    [...provinces.values()].map((p) => ({
      id: provinceId(p.i),
      sourceId: p.i,
      name: p.name,
      stateId: (p.state ?? 0) > 0 ? stateId(p.state) : null
    })),
    'provinceId'
  );
  const cultureRows = summed([...cultures.values()].map((c) => ({ id: cultureId(c.i), sourceId: c.i, name: c.name })), 'cultureId');
  const options = settings.options ?? {};
  return {
    identity,
    sourceSettings: {
      populationRate: rate,
      urbanization: Number(settings.urbanization),
      urbanInhabitantsPerPoint: perPoint,
      ruralInhabitantsPerPoint: rate,
      distanceUnit: settings.distanceUnit ?? 'mi',
      distanceScale: number(settings.distanceScale) || 1,
      year: options.year ?? null,
      era: options.era ?? null
    },
    mapSize: { width: info.width, height: info.height },
    counts: {
      settlements: settlements.length,
      provinces: provinceRows.length,
      states: stateRows.length,
      cultures: cultureRows.length
    },
    population: { named, rural, total: named + rural },
    classDistribution: classes.map((entry, index) => {
      const members = settlements.filter((s) => s.class === entry.id);
      return {
        id: entry.id,
        label: entry.label,
        minPopulation: index > 0 ? classes[index - 1].maxPopulation : 0,
        maxPopulation: entry.maxPopulation ?? null,
        count: members.length,
        population: sumOf(members, (s) => s.population)
      };
    }),
    invalidRecords,
    removedCount,
    settlements,
    states: stateRows,
    provinces: provinceRows,
    cultures: cultureRows
  };
}
