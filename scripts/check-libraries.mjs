/** Says what the installed Drusniel libraries offer and which wishes of lab/config/dressing.yaml they cannot fulfil. */
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const lab = fileURLToPath(new URL('../lab/', import.meta.url));
const { createServer } = await import(pathToFileURL(createRequire(`${lab}package.json`).resolve('vite')).href);
const server = await createServer({ root: lab, configFile: `${lab}vite.config.ts`, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
try {
  const { reportLibraries } = await server.ssrLoadModule('/src/scene/libraries.ts');
  for (const { name, version, offers, missing } of reportLibraries()) {
    console.log(`${name} ${version}: ${offers}`);
    for (const wish of missing) console.log(`  falls back: ${wish}`);
  }
} finally {
  await server.close();
}
