/**
 * Measures every house design a town may use, so that the Lab can lay out a town before its houses are built.
 * Run it after a new version of the house library or a change to `overrides.houses` or `realms`; a test says when.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const lab = fileURLToPath(new URL('../lab/', import.meta.url));
const library = (name) => import(new URL(`../lab/node_modules/@drusniel/procedural-house/package-dist/${name}.js`, import.meta.url).href);

if (isMainThread) {
  const { createServer } = await import(pathToFileURL(createRequire(`${lab}package.json`).resolve('vite')).href);
  const server = await createServer({ root: lab, configFile: `${lab}vite.config.ts`, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  const { housesToMeasure, measuredFor } = await server.ssrLoadModule('/src/scene/measured.ts');
  const jobs = housesToMeasure();
  const basis = measuredFor();
  await server.close();
  const sizes = {};
  const hands = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)));
  await Promise.all(Array.from({ length: hands }, (_, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, n) => n % hands === i) });
    worker.on('message', ({ key, size }) => { sizes[key] = size; });
    worker.on('error', reject);
    worker.on('exit', resolve);
  })));
  if (Object.keys(sizes).length !== jobs.length) throw new Error('Not every design was measured');
  const rows = Object.keys(sizes).sort().map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(sizes[key])}`);
  writeFileSync(`${lab}src/config/extents.generated.json`, `{\n "basis": ${JSON.stringify(basis)},\n "sizes": {\n${rows.join(',\n')}\n }\n}\n`);
  console.log(`${rows.length} designs measured`);
} else {
  const { generateHouseLevels, normalizeHouseRecipe } = await library('index');
  const flat = ({ bounds: { min, max } }) => [min[0], max[0], min[2], max[2]];
  for (const { key, recipe } of workerData) {
    const normal = normalizeHouseRecipe(recipe);
    const [near, middle] = [flat(generateHouseLevels(normal, ['near'])[0]), flat(generateHouseLevels(normal, ['middle'])[0])];
    parentPort.postMessage({ key, size: near.join() === middle.join() ? near : [...near, ...middle] });
  }
}
