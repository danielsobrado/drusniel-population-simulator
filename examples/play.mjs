/** Plays three years in three towns and tells what came of them. Run `npm run build:lib` first, then `node examples/play.mjs`. */
import { readFileSync } from 'node:fs';
import { SimulationHost } from '@drusniel/population-simulator';

const host = new SimulationHost();
host.loadWorld(readFileSync(new URL('../lab/public/ilondar.map.json', import.meta.url), 'utf8'));
host.create({ seed: 42, changes: { 'simulation.plots.hatchPerMonth': 0.1 } });
const { overview } = host.step(3 * 360);

console.log(overview.date.label);
for (const { name, population, named } of overview.towns) console.log(`${name}: ${population} people, ${named} known by name`);
for (const { label, plot, members } of host.plots()) console.log(`${label} (${plot.stage}): ${members.map((m) => m.name).join(', ')}`);

const [somebody] = host.people(overview.towns[0].id).filter((p) => p.alive);
console.log(host.person(somebody.id).told.detailed);
console.log(host.ask(somebody.id, 'Any news?'));
