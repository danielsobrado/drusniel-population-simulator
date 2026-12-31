import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'package-dist',
    emptyOutDir: true,
    minify: false,
    // Whoever talks brings it.
    rolldownOptions: { external: ['@mlc-ai/web-llm'] },
    lib: {
      entry: { index: 'src/library/index.ts', worker: 'src/library/worker/entry.ts', 'worker-client': 'src/library/worker/client.ts', talk: 'src/library/talk/index.ts', 'talk-worker': 'src/library/talk/worker.ts' },
      formats: ['es']
    }
  }
});
