import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'package-dist',
    emptyOutDir: true,
    minify: false,
    lib: {
      entry: { index: 'src/library/index.ts', worker: 'src/library/worker/entry.ts', 'worker-client': 'src/library/worker/client.ts' },
      formats: ['es']
    }
  }
});
