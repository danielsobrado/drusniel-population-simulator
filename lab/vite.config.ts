import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const library = (path: string): string => fileURLToPath(new URL(`../src/library/${path}`, import.meta.url));

/** Versions as installed: the packages do not export their package.json. */
const versions = Object.fromEntries(['house', 'npc', 'stone', 'valleys'].map((name) =>
  [name, JSON.parse(readFileSync(new URL(`node_modules/@drusniel/procedural-${name}/package.json`, import.meta.url), 'utf8')).version]));

export default defineConfig({
  base: './',
  // The Lab uses the simulator under the names a game would, from the source beside it.
  resolve: {
    dedupe: ['three'],
    alias: [
      { find: /^@drusniel\/population-simulator$/, replacement: library('index.ts') },
      { find: /^@drusniel\/population-simulator\/talk$/, replacement: library('talk/index.ts') },
      { find: /^@drusniel\/population-simulator\/worker-client$/, replacement: library('worker/client.ts') }
    ]
  },
  define: { __LIBRARIES__: JSON.stringify(versions) },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  server: { port: 5290, strictPort: true, fs: { allow: ['..'] } },
  // The libraries start workers of their own, which bundled dependencies cannot find. All must share one three.js.
  optimizeDeps: {
    include: ['three', 'three/webgpu', 'three/tsl', 'three/addons/controls/OrbitControls.js'],
    exclude: ['@drusniel/procedural-house', '@drusniel/procedural-npc', '@drusniel/procedural-stone', '@drusniel/procedural-valleys']
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 }
});
