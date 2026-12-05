import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = fileURLToPath(new URL('.', import.meta.url));

// Tests run against grid-config's sources, so it needs no build first.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@widgetstools\/grid-config\/options$/, replacement: resolve(here, '../grid-config/src/options/index.ts') },
      { find: /^@widgetstools\/grid-config$/, replacement: resolve(here, '../grid-config/src/index.ts') },
    ],
  },
  test: { root: here, environment: 'node', include: ['test/**/*.test.ts'] },
});
