import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// One config for three jobs:
//   vite        -> runs the demo in ./demo
//   vite build  -> builds the library from ./src into ./dist
//   vitest      -> runs ./test in jsdom
const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ command }) => ({
  // Tailwind is for the demo page only; the library's CSS is plain.
  plugins: command === 'serve' ? [react(), tailwindcss()] : [react()],
  root: command === 'serve' ? resolve(here, 'demo') : undefined,
  resolve: {
    // Use the design system's sources in the demo and tests, so it needs no build first.
    // The library build keeps it external.
    alias:
      command === 'build'
        ? {}
        : {
            '@widgetstools/design-system/ag-grid': resolve(here, '../design-system/src/ag-grid.ts'),
            '@widgetstools/design-system/react': resolve(here, '../design-system/src/react.ts'),
            '@widgetstools/design-system/tailwind.css': resolve(here, '../design-system/css/tailwind.css'),
            '@widgetstools/design-system/tokens.css': resolve(here, '../design-system/css/tokens.css'),
            '@widgetstools/design-system/fonts.css': resolve(here, '../design-system/css/fonts.css'),
            '@widgetstools/design-system': resolve(here, '../design-system/src/index.ts'),
            '@widgetstools/grid-config': resolve(here, '../grid-config/src/index.ts'),
            '@widgetstools/datagrid-studio': resolve(here, '../datagrid-studio/src/index.ts'),
          },
  },
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: resolve(here, 'src/index.ts'),
      formats: ['es'],
      fileName: 'datagrid',
      cssFileName: 'datagrid',
    },
    rollupOptions: {
      // Provided by the host app (peer dependencies).
      external: [/^@widgetstools\//, /^react($|\/)/, /^react-dom($|\/)/, /^ag-grid-community($|\/)/, /^ag-grid-enterprise($|\/)/],
    },
  },
  test: {
    root: here,
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
  },
}));
