import type { ColumnLayout } from '@widgetstools/grid-config';
import { describe, expect, it } from 'vitest';

import { ColumnSync, headerTemplate } from '../src/columns';

describe('headerTemplate', () => {
  it('lays out the parts in order with the icon beside the label', () => {
    expect(headerTemplate(undefined)).toBeUndefined();
    expect(headerTemplate({ label: 'Px' })).toBeUndefined();
    const t = headerTemplate({ icon: { name: 'dollar', position: 'before' }, parts: ['menu', 'label', 'sort'] })!;
    expect(t.indexOf('eMenu')).toBeLessThan(t.indexOf('eLabel'));
    expect(t.indexOf('wt-dg-hdr-icon')).toBeLessThan(t.indexOf('eText'));
    expect(t.indexOf('eLabel')).toBeLessThan(t.indexOf('eSortIndicator'));
    expect(t).not.toContain('eFilterButton');
  });
});

describe('ColumnSync', () => {
  it('applies header and cell settings, and puts the column’s own values back when cleared', () => {
    let layout: ColumnLayout | undefined = { header: { label: 'Px', tooltip: 'Last price', parts: ['label', 'sort'] }, cells: { parts: ['value', 'bar'] } };
    const sync = new ColumnSync(() => layout);
    const own = { colId: 'price', headerName: 'Price', headerComponentParams: { x: 1 } };
    const synced = sync.def(own);
    expect(synced.headerName).toBe('Px');
    expect(synced).toMatchObject({ headerTooltip: 'Last price', headerComponentParams: { x: 1 } });
    expect((synced.headerComponentParams as { template?: string }).template).toContain('eSortIndicator');
    expect(typeof (synced as { cellRenderer?: unknown }).cellRenderer).toBe('function');
    expect(sync.def(synced)).toBe(synced);

    layout = undefined;
    expect(sync.def(synced)).toEqual(own);
  });

  it('treats values it did not set as the column’s own', () => {
    const sync = new ColumnSync(() => ({ header: { label: 'Px' } }));
    sync.def({ colId: 'price', headerName: 'Price' });
    const fromApp = { colId: 'price', headerName: 'Last' };
    expect(sync.def(fromApp).headerName).toBe('Px');
  });
});
