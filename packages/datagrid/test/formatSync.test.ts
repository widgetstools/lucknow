import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef } from 'ag-grid-community';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FormatStore, bindFormats, syncNumberFormatters } from '../src/format';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('number formatters on a real grid', () => {
  it('settles: a column with sign colors is not rewritten again and again', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const api = createGrid(
      el,
      {
        columnDefs: [
          { field: 'name' },
          { field: 'pnl', cellClassRules: { 'app-big': (p) => Math.abs(p.value) > 100 } },
        ],
        rowData: [{ name: 'a', pnl: -5 }],
      },
      { modules: [AllEnterpriseModule] },
    );
    const store = new FormatStore();
    store.update('pnl', { signColors: true, decimals: 1 });
    const unbind = bindFormats(api, store, 'test');
    const set = vi.spyOn(api, 'setGridOption');
    await new Promise((r) => setTimeout(r, 50));

    // getColumnDefs() hands back copies; the formatter and rules must still be seen as in place.
    expect(syncNumberFormatters(api, store)).toBe(false);
    expect(set.mock.calls.filter(([key]) => key === 'columnDefs')).toHaveLength(0);
    const rules = (api.getColumnDefs()![1] as ColDef).cellClassRules as Record<string, unknown>;
    expect(Object.keys(rules)).toEqual(['app-big', 'wt-fmt-pos', 'wt-fmt-neg']);

    unbind();
    api.destroy();
  });
});
