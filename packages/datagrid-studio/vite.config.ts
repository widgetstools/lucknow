import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// vite build -> the library from ./src into ./dist; vitest -> ./test in jsdom.
// Styling is Tailwind classes: the host app's Tailwind build scans this package's sources.
const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ command }) => ({
  plugins: [react()],
  resolve: {
    alias: command === 'build' ? {} : {
            '@widgetstools/grid-config/options': resolve(here, '../grid-config/src/options/index.ts'),
            '@widgetstools/grid-config': resolve(here, '../grid-config/src/index.ts'),
          },
  },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    sourcemap: true,
    lib: { entry: resolve(here, 'src/index.ts'), formats: ['es'], fileName: 'studio' },
    rollupOptions: {
      external: [/^@widgetstools\//, /^react($|\/)/, /^react-dom($|\/)/, /^radix-ui($|\/)/, /^@radix-ui\//, /^lucide-react/, 'clsx', 'tailwind-merge', 'class-variance-authority'],
    },
  },
  test: {
    root: here,
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
  },
}));
