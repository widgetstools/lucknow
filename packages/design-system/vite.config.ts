import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss()],
  root: command === 'serve' ? resolve(here, 'demo') : undefined,
  resolve: {
    // The demo uses the sibling packages' sources, so no build is needed to run it.
    alias: {
      '@widgetstools/datagrid/style.css': resolve(here, '../datagrid/src/styles.css'),
      '@widgetstools/datagrid': resolve(here, '../datagrid/src/index.ts'),
      '@widgetstools/grid-config': resolve(here, '../grid-config/src/index.ts'),
      '@widgetstools/design-system/ag-grid': resolve(here, 'src/ag-grid.ts'),
      '@widgetstools/design-system/react': resolve(here, 'src/react.ts'),
      '@widgetstools/design-system': resolve(here, 'src/index.ts'),
    },
  },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: {
        index: resolve(here, 'src/index.ts'),
        'ag-grid': resolve(here, 'src/ag-grid.ts'),
        react: resolve(here, 'src/react.ts'),
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: [/^react($|\/)/, /^react-dom($|\/)/, /^ag-grid-community($|\/)/, /^ag-grid-enterprise($|\/)/],
    },
  },
  test: {
    root: here,
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
}));
