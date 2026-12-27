/** Turns the YAML of config/ into the JSON the library ships, checked on the way. `--check` only compares. */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');
const read = async (name) => {
  const value = parse(await readFile(resolve(root, 'config', `${name}.yaml`), 'utf8'));
  if (typeof value !== 'object' || value === null) throw new Error(`config/${name}.yaml must contain an object`);
  return value;
};
const need = (test, message) => { if (!test) throw new Error(message); };
const close = (weights, total) => Math.abs(Object.values(weights).reduce((a, b) => a + b, 0) - total) < 1e-6;

function checkClasses(classes, npc) {
  let previous = 0;
  classes.forEach(({ id, maxPopulation }, i) => {
    need(i === classes.length - 1 ? maxPopulation === null : maxPopulation > previous, `classification ${id}: only the last class has no limit, and limits increase`);
    previous = maxPopulation;
    const range = npc.ranges[id];
    need(range && range.min >= 0 && range.max >= range.min, `npc-population: ranges.${id} needs min and max`);
  });
}

function peoplesOf(own, ancestries, profiles) {
  const cultures = { ...own.cultures, ...own.culturalSeeds };
  for (const [key, row] of Object.entries(cultures)) {
    if (row.status === 'core') need(close(row.ancestryWeights, 1) && Object.keys(row.ancestryWeights).every((a) => a in ancestries), `${key}: ancestry weights must be of known ancestries and add up to 1`);
    else need(row.ancestry in ancestries, `${key}: unknown ancestry ${row.ancestry}`);
  }
  const states = {};
  for (const [region, row] of Object.entries(own.regions)) {
    for (const name of row.states) (states[name.toLowerCase()] ??= []).push(region);
    for (const [people, races] of Object.entries(row.towns)) {
      need(people in cultures, `${region}: unknown people ${people}`);
      need(close(races, 100) && Object.keys(races).every((a) => a in ancestries), `${region}.${people}: percentages must be of known ancestries and add up to 100`);
    }
  }
  const regions = Object.entries(own.regions);
  return {
    catalogId: own.catalogId,
    mapNames: own.mapNames,
    sourceMappings: Object.fromEntries(own.sourceMappings.map((row) => [String(row.sourceId), row.targetKey ?? null])),
    cultures,
    ancestries,
    profiles,
    assignments: {},
    regions: {
      states,
      settings: Object.fromEntries(regions.map(([key, row]) => [key, row.setting])),
      delved: Object.fromEntries(regions.filter(([, row]) => row.delved?.length).map(([key, row]) => [key, row.delved])),
      towns: Object.fromEntries(regions.map(([key, row]) => [key, Object.fromEntries(Object.entries(row.towns).map(([people, races]) => [people, Object.fromEntries(Object.entries(races).map(([race, share]) => [race, share / 100]))]))]))
    },
    mappedMapIds: own.mapIds
  };
}

const [world, npc, pilot, simulation, naming, society, economy, plots, ilondar, { ancestries }, { profiles }] = await Promise.all(
  ['world', 'npc-population', 'pilot-selection', 'simulation', 'names', 'society', 'economy', 'plots', 'ilondar', 'ancestries', 'cultural-behavior'].map(read)
);
checkClasses(world.classification, npc);
simulation.people.naming = naming;
simulation.plots = plots;
const outputs = {
  'simulator.generated.json': { world, npc, pilot, rules: { simulation, society, economy, peoples: peoplesOf(ilondar, ancestries, profiles) } }
};
for (const name of ['lab', 'dressing', 'settings', 'scenes']) {
  try {
    outputs[`${name}.generated.json`] = await read(name);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
for (const [name, value] of Object.entries(outputs)) {
  const path = resolve(root, 'src/config', name);
  const expected = `${JSON.stringify(value, null, 1)}\n`;
  if (!checkOnly) await writeFile(path, expected);
  else if ((await readFile(path, 'utf8').catch(() => '')) !== expected) throw new Error(`${name} is out of date. Run npm run generate:config and commit the result.`);
}
