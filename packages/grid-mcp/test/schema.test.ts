import { readFileSync } from 'node:fs';

import { layoutFileJsonSchema, makeLayoutFile, emptyLayout, seedJsonSchema } from '@widgetstools/grid-config';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

// What VS Code checks seed.json and .gridlayout.json files against, as a JSON Schema validator sees it.
const ajv = new Ajv({ allErrors: true, strict: false });

describe('JSON Schema for editors', () => {
  it('passes the demo seed and flags a misspelled rule target', () => {
    const check = ajv.compile(seedJsonSchema());
    const seed = JSON.parse(readFileSync(new URL('../../datagrid/demo/seed.json', import.meta.url), 'utf8'));
    expect(check(seed), JSON.stringify(check.errors)).toBe(true);
    const [grid] = Object.values<{ layouts: { rules?: unknown[] }[] }>(seed.grids);
    grid!.layouts[0]!.rules = [{ id: 'r1', name: 'Big', target: 'colum', when: '[Notional] > 1', style: {} }];
    expect(check(seed)).toBe(false);
    expect(JSON.stringify(check.errors)).toContain('/rules/0/target');
  });

  it('passes a layout file the grid exports', () => {
    const check = ajv.compile(layoutFileJsonSchema());
    const file = makeLayoutFile('orders', [{ name: 'Risk', layout: emptyLayout() }]);
    expect(check(file), JSON.stringify(check.errors)).toBe(true);
    expect(check({ ...file, kind: 'layout' })).toBe(false);
  });
});
