import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vitest/config';

// One config for three jobs:
//   vite        -> runs the demo in ./demo
//   vite build  -> builds the library from ./src into ./dist
//   vitest      -> runs ./test in jsdom, and ./test/visual in headless Chromium (screenshots)
const here = fileURLToPath(new URL('.', import.meta.url));

/**
 * The demo's assistant endpoint (POST /api/grid-assistant), on the dev server: the API key stays in
 * Node, as it would on an app's server. Credentials come from the environment (ANTHROPIC_API_KEY,
 * or `ant auth login`).
 */
const assistantEndpoint = (): Plugin => ({
  name: 'grid-assistant',
  configureServer(server) {
    let handler: ((req: unknown, res: unknown) => Promise<void>) | undefined;
    server.middlewares.use('/api/grid-assistant', async (req, res) => {
      try {
        if (!handler) {
          const m = await server.ssrLoadModule(resolve(here, '../grid-assistant/src/index.ts'));
          handler = m.toNodeHandler(m.createAssistant());
        }
        await handler!(req, res);
      } catch (e) {
        if (!res.headersSent) res.writeHead(500).end(`The assistant could not start: ${(e as Error).message}`);
      }
    });
  },
});

export default defineConfig(({ command }) => ({
  // Tailwind is for the demo page only; the library's CSS is plain.
  plugins: command === 'serve' ? [react(), tailwindcss(), assistantEndpoint()] : [react()],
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
      // The dev bridge is its own entry, loaded only behind import.meta.env.DEV (scripts/check-bridge.mjs).
      entry: { datagrid: resolve(here, 'src/index.ts'), bridge: resolve(here, 'src/bridge.ts') },
      formats: ['es'],
      fileName: (_format, name) => `${name}.js`,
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
          // One file at a time: the timing budgets need the browser to themselves.
          fileParallelism: false,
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
