import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// vite build -> the library from ./src into ./dist; vitest -> ./test in Node (no DOM needed).
const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      // The options catalogue is its own entry, loaded only by the studio and tools that search it.
      entry: { 'grid-config': resolve(here, 'src/index.ts'), options: resolve(here, 'src/options/index.ts') },
      formats: ['es'],
    },
    rollupOptions: {
      external: [/^zod($|\/)/],
    },
  },
  test: {
    root: here,
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
