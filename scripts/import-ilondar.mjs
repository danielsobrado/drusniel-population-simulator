/**
 * Takes Ilondar from a checkout of drusniel-world-builder: who its peoples are, and a map without what the simulator
 * and the Lab never read. usage: npm run import:ilondar -- <world-builder folder>
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { parse, stringify } from 'yaml';

const from = resolve(process.argv[2] ?? '../drusniel-world-builder');
const yaml = async (path) => parse(await readFile(resolve(from, path), 'utf8'));
const pick = (row, keys) => Object.fromEntries(keys.filter((key) => row[key] !== undefined).map((key) => [key, row[key]]));

const { catalogId, source, sourceMappings, cultures, culturalSeeds } = await yaml('config/cultures.yaml');
const { regions } = await yaml('config/region-peoples.yaml');
const { loreRealms } = await yaml('config/visual-identity.yaml');
const { mapId, simulated } = { mapId: 'ilondar-2026', simulated: 'maps/Ilondar Full 2026-07-23-20-37.json' };
const cultureKeys = ['id', 'displayName', 'status', 'azgaarCultureIds', 'ancestry', 'ancestryWeights', 'identity', 'values', 'rule'];
const people = {
  catalogId,
  mapIds: [mapId],
  mapNames: source.mapNames,
  sourceMappings: sourceMappings.map((row) => pick(row, ['sourceId', 'targetType', 'targetKey'])),
  cultures: Object.fromEntries(Object.entries(cultures).map(([key, row]) => [key, pick(row, cultureKeys)])),
  culturalSeeds: Object.fromEntries(Object.entries(culturalSeeds).map(([key, row]) => [key, pick(row, cultureKeys)])),
  regions: Object.fromEntries(Object.entries(regions).map(([key, row]) => [key, { states: loreRealms[key].azgaarStateNames, ...pick(row, ['setting', 'towns', 'delved']) }]))
};
await writeFile('config/ilondar.yaml', `# The peoples of Ilondar. Written by scripts/import-ilondar.mjs from drusniel-world-builder: change them there.\n${stringify(people, { lineWidth: 140 })}`);

const text = await readFile(resolve(from, simulated), 'utf8');
const { info, settings, mapCoordinates, pack, biomesData, notes, nameBases } = JSON.parse(text);
const rows = (list, keys) => (list ?? []).map((row) => (row && typeof row === 'object' ? pick(row, keys) : row));
const short = (n) => Math.round(n * 100) / 100;
// Points keep their exact place where the simulator measures by them; outlines are only drawn.
const map = {
  sourceFingerprint: `sha256:${createHash('sha256').update(text).digest('hex')}`,
  info,
  settings,
  mapCoordinates,
  biomesData: pick(biomesData, ['i', 'name', 'color', 'habitability']),
  nameBases: nameBases.map((base) => pick(base, ['name', 'i', 'min', 'max', 'd', 'm', 'b'])),
  notes: notes.filter((note) => /^marker/.test(note.id)).map((note) => pick(note, ['id', 'name'])),
  pack: {
    vertices: pack.vertices.map((v) => pick({ ...v, p: v.p.map(short) }, ['i', 'p'])),
    cells: pack.cells.map((c) => pick(c, ['i', 'v', 'c', 'p', 'h', 'f', 't', 'r', 'biome', 'pop', 'culture', 'state', 'province', 'burg', 'religion'])),
    features: rows(pack.features, ['i', 'type', 'land', 'name', 'group']),
    cultures: rows(pack.cultures, ['i', 'name', 'base', 'color', 'removed']),
    states: rows(pack.states, ['i', 'name', 'fullName', 'color', 'capital', 'form', 'formName', 'removed', 'pole']),
    provinces: rows(pack.provinces, ['i', 'name', 'fullName', 'formName', 'state', 'burg', 'color', 'removed']),
    religions: rows(pack.religions, ['i', 'name', 'type', 'removed']),
    burgs: pack.burgs.map((b) => { const { coa, link, ...own } = b ?? {}; return own; }),
    rivers: rows(pack.rivers, ['i', 'name', 'width', 'sourceWidth', 'widthFactor', 'cells', 'mouth', 'parent']),
    markers: rows(pack.markers, ['i', 'type', 'x', 'y', 'cell', 'icon']),
    routes: pack.routes,
    goods: pack.goods.map(({ icon, ...good }) => good),
    markets: pack.markets,
    deals: pack.deals
  }
};
await writeFile('lab/public/ilondar.map.json', JSON.stringify(map));
