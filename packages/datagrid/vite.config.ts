import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// One config for three jobs:
//   vite        -> runs the demo in ./demo
//   vite build  -> builds the library from ./src into ./dist
//   vitest      -> runs ./test in jsdom, and ./test/visual in headless Chromium (screenshots)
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
            '@widgetstools/grid-config/options': resolve(here, '../grid-config/src/options/index.ts'),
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
      external: [/^@widgetstools\//, /^react($|\/)/, /^react-dom($|\/)/, /^ag-grid-community($|\/)/, /^ag-grid-enterprise($|\/)/, /^lucide-react($|\/)/],
    },
  },
  test: {
    root: here,
    projects: [
      {
        extends: true,
        test: { name: 'unit', environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}'], exclude: ['test/visual/**'], setupFiles: ['test/setup.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'visual',
          include: ['test/visual/**/*.test.{ts,tsx}'],
          browser: {
            enabled: true,
            headless: true,
            // PLAYWRIGHT_CHROMIUM_EXECUTABLE runs them on another local Chromium build when needed.
            provider: playwright({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined } }),
            instances: [{ browser: 'chromium', viewport: { width: 1000, height: 640 } }],
            // Strict colors: pixelmatch's default tolerance (0.1) misses a one-step change of grey.
            expect: { toMatchScreenshot: { comparatorName: 'pixelmatch', comparatorOptions: { threshold: 0.01 } } },
          },
        },
      },
    ],
  },
}));
