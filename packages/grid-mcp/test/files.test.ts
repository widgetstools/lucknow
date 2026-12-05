import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseSeed } from '@widgetstools/grid-config';
import { afterEach, describe, expect, it } from 'vitest';

import { applyOpsToFile, checkFile, findFiles, getLayout, inside, listGrids } from '../src/files';
import { SEED, workspace } from './helpers';

let done: (() => Promise<void>) | undefined;
afterEach(() => done?.());
const ws = async (files: Record<string, unknown>) => {
  const w = await workspace(files);
  done = w.done;
  return w.root;
};

const RULE = { op: 'rule.add', rule: { id: 'sells', name: 'Sells over 1M', target: 'row', when: '[Notional] >= 1000000 AND [Side] = "SELL"', style: { color: 'var(--negative)' } } };

describe('seed and layout files', () => {
  it('finds seed and layout files, and lists their grids and layouts', async () => {
    const root = await ws({
      'app/public/seed.json': SEED,
      'app/layouts/scalping.gridlayout.json': {
        kind: 'gridlayout',
        fileVersion: 1,
        grid: 'orders-blotter',
        exportedAt: '2026-12-04T00:00:00.000Z',
        layouts: [{ name: 'Scalping', layout: { schemaVersion: 1, columns: {} } }],
      },
      'node_modules/x/seed.json': SEED,
    });
    expect(await findFiles(root)).toEqual(['app/layouts/scalping.gridlayout.json', 'app/public/seed.json']);
    const grids = await listGrids(root);
    expect(grids.map((g) => [g.file, g.grid, g.layouts.map((l) => l.id)])).toEqual([
      ['app/layouts/scalping.gridlayout.json', 'orders-blotter', ['Scalping']],
      ['app/public/seed.json', 'orders-blotter', ['desk-default']],
    ]);
    await expect(getLayout(root, 'orders-blotter')).rejects.toThrow(/say which file/);
    expect((await getLayout(root, 'orders-blotter', undefined, 'app/public/seed.json')).layout).toMatchObject({ id: 'desk-default' });
    expect(() => inside(root, '../../package.json')).toThrow(/outside the workspace/);
  });

  it('dry-runs operations, then writes only that layout and raises the seed version', async () => {
    const root = await ws({ 'seed.json': SEED });
    const req = { grid: 'orders-blotter', layout: 'risk', name: 'Risk', ops: [{ op: 'format.update', columns: ['notional'], patch: { scale: 'M' } }, RULE] };
    const dry = await applyOpsToFile(root, req);
    expect(dry).toMatchObject({ file: 'seed.json', created: true, written: false, problems: [] });
    expect(dry.operations).toEqual(['Notional: in millions', 'Rule “Sells over 1M” added']);
    expect(dry.changes).toContain('Rule “Sells over 1M”: added ([Notional] >= 1000000 AND [Side] = "SELL")');
    expect(await readFile(join(root, 'seed.json'), 'utf8')).toBe(SEED);

    const wrote = await applyOpsToFile(root, { ...req, dryRun: false });
    expect(wrote.written).toBe(true);
    const text = await readFile(join(root, 'seed.json'), 'utf8');
    const seed = parseSeed(JSON.parse(text));
    expect(seed.seedVersion).toBe(5);
    expect(seed.grids['orders-blotter']!.layouts!.map((l) => l.id)).toEqual(['desk-default', 'risk']);
    expect(seed.grids['orders-blotter']!.layouts![1]).toMatchObject({ id: 'risk', name: 'Risk', rules: [{ target: 'row' }], columns: { notional: { format: { scale: 'M' } } } });
    // The other layout's line is as it was.
    expect(text).toContain('{ "id": "desk-default", "name": "Desk default", "columns": { "qty": { "format": { "decimals": 0 } } } }');
  });

  it('reports bad operations and a broken file, and writes nothing', async () => {
    const root = await ws({ 'seed.json': SEED.replace('"columns": { "qty"', '"rules": [{ "id": "r", "name": "R", "target": "colum", "when": "TRUE", "style": {} }], "columns": { "qty"') });
    expect(await checkFile(root, 'seed.json')).toEqual([expect.objectContaining({ path: 'grids.orders-blotter.layouts[0].rules[0].target' })]);
    const broken = await applyOpsToFile(root, { grid: 'orders-blotter', layout: 'desk-default', ops: [RULE], dryRun: false });
    expect(broken.written).toBe(false);
    expect(broken.problems[0]!.path).toBe('grids.orders-blotter.layouts[0].rules[0].target');

    const root2 = await ws({ 'seed.json': SEED });
    const bad = await applyOpsToFile(root2, { grid: 'orders-blotter', layout: 'desk-default', ops: [{ op: 'rule.add', rule: { ...RULE.rule, target: 'colum' } }, { op: 'nope' }] });
    expect(bad.problems.map((p) => p.path)).toEqual(['ops[0].rule.target', 'ops[1].op']);
    expect((await applyOpsToFile(root2, { grid: 'orders-blotter', layout: 'missing', ops: [RULE] })).problems[0]!.message).toMatch(/give a name to make it/);
  });

  it('edits a layout in a .gridlayout.json file', async () => {
    const file = { kind: 'gridlayout', fileVersion: 1, grid: 'orders-blotter', exportedAt: '2026-12-04T00:00:00.000Z', layouts: [{ name: 'Scalping', layout: { schemaVersion: 1, columns: {} } }] };
    const root = await ws({ 'scalping.gridlayout.json': file });
    const r = await applyOpsToFile(root, { grid: 'orders-blotter', layout: 'Scalping', ops: [RULE], dryRun: false });
    expect(r).toMatchObject({ written: true, problems: [] });
    const saved = JSON.parse(await readFile(join(root, 'scalping.gridlayout.json'), 'utf8'));
    expect(saved.layouts[0].layout.rules[0].id).toBe('sells');
  });
});
