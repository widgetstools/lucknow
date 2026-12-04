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
      entry: resolve(here, 'src/index.ts'),
      formats: ['es'],
      fileName: 'grid-config',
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
