import 'fake-indexeddb/auto';

import type { GridApi } from 'ag-grid-community';
import { IDBFactory } from 'fake-indexeddb';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DataGrid, LayoutStore, useDataGrid, type LayoutSession } from '../src';

interface Row {
  id: number;
  name: string;
  price: number;
}

const rows: Row[] = [
  { id: 1, name: 'Apple', price: 228.5 },
  { id: 2, name: 'Microsoft', price: 415.25 },
];

const seed = {
  seedVersion: 2,
  grids: {
    blotter: {
      columns: [
        { colId: 'name', field: 'name', headerName: 'Name', type: 'text' },
        { colId: 'price', field: 'price', headerName: 'Price', type: 'number' },
      ],
      gridOptions: { rowHeight: 30 },
      defaultLayout: 'desk',
      layouts: [
        { id: 'desk', name: 'Desk default', columns: { price: { format: { bold: true } } } },
        { id: 'quiet', name: 'Quiet', columns: {} },
      ],
    },
  },
};

afterEach(cleanup);

/** Renders a grid booted from the seed alone (no columnDefs) and hands back its layout session. */
async function boot(store: LayoutStore) {
  let session!: LayoutSession;
  let api!: GridApi<Row>;
  function Grab() {
    session = useDataGrid().layouts!;
    return null;
  }
  const ui = (
    <div style={{ height: 300 }}>
      <DataGrid<Row>
        gridId="blotter"
        seed={seed}
        layoutStorage={store}
        gridOptions={{ rowData: rows, getRowId: (p) => String(p.data.id) }}
        onGridReady={(a) => (api = a)}
      >
        <Grab />
      </DataGrid>
    </div>
  );
  const result = render(ui);
  await waitFor(() => expect(session?.ready).toBe(true));
  return { ...result, session: () => session, api: () => api };
}

const freshStore = () => new LayoutStore(`test-${Math.random()}`, new IDBFactory());

describe('layouts', () => {
  it('boots the grid from seed.json: columns, options and the default global layout', async () => {
    const { session, api } = await boot(freshStore());
    expect(api().getColumns()?.map((c) => c.getColId())).toEqual(['name', 'price']);
    expect(api().getGridOption('rowHeight')).toBe(30);
    expect(session().current?.name).toBe('Desk default');
    expect(session().current?.scope).toBe('global');
    expect(session().controller.layout.columns.price?.format).toEqual({ bold: true });
  });

  it('saves a copy of a global layout with the column arrangement, as version 1, then version 2', async () => {
    const store = freshStore();
    const { session, api } = await boot(store);
    expect(session().canSave).toBe(false);

    act(() => api().applyColumnState({ state: [{ colId: 'price', sort: 'desc' }] }));
    await waitFor(() => expect(session().gridStateDirty).toBe(true));
    await act(() => session().saveAs('My view'));
    expect(session().current).toMatchObject({ name: 'My view', scope: 'personal', version: 1 });
    expect(session().dirty).toBe(false);
    const saved = (await store.version(session().current!.id, 1))!.layout;
    expect(saved.columns.price?.format).toEqual({ bold: true });
    expect(JSON.stringify(saved.state?.sort)).toContain('"desc"');

    act(() => void session().controller.apply({ op: 'format.update', columns: ['name'], patch: { italic: true } }));
    expect(session().pendingChanges()).toEqual([{ kind: 'added', subject: 'Name format', detail: 'italic' }]);
    await act(() => session().save());
    expect(session().current?.version).toBe(2);
    expect((await store.versions(session().current!.id)).map((v) => v.version)).toEqual([2, 1]);
  });

  it('switches layouts, keeps drafts across a reload, and restores the last layout shown', async () => {
    const store = freshStore();
    const first = await boot(store);
    await act(() => first.session().open('global:quiet'));
    expect(first.session().controller.layout.columns).toEqual({});
    act(() => void first.session().controller.apply({ op: 'format.update', columns: ['price'], patch: { underline: true } }));
    // Wait for the draft to be written, then "reload".
    await waitFor(async () => expect(await store.getDraft('global:quiet')).toBeTruthy());
    first.unmount();

    const second = await boot(store);
    expect(second.session().current?.name).toBe('Quiet');
    expect(second.session().dirty).toBe(true);
    expect(second.session().controller.layout.columns.price?.format).toEqual({ underline: true });
  });

  it('still opens when a stored layout was saved by a newer version of the app', async () => {
    const store = freshStore();
    const first = await boot(store);
    await act(() => first.session().saveAs('Mine'));
    const id = first.session().current!.id;
    first.unmount();
    const newer = { schemaVersion: 99, columns: {} } as never;

    // Unsaved changes from a newer app: the saved version opens.
    await store.putDraft(id, newer);
    const second = await boot(store);
    expect(second.session().current?.name).toBe('Mine');
    expect(second.session().dirty).toBe(false);
    second.unmount();

    // The saved version itself from a newer app: the next layout opens.
    await store.putDraft(id, undefined);
    await store.saveVersion(id, newer);
    const third = await boot(store);
    expect(third.session().current?.name).toBe('Desk default');
  });

  it('restores an earlier version as an undoable draft, and applies its column arrangement', async () => {
    const { session, api } = await boot(freshStore());
    await act(() => session().saveAs('Mine'));
    act(() => api().applyColumnState({ state: [{ colId: 'name', hide: true }] }));
    await waitFor(() => expect(session().gridStateDirty).toBe(true));
    await act(() => session().save());
    expect(api().getColumn('name')?.isVisible()).toBe(false);

    await act(() => session().restore(1));
    expect(api().getColumn('name')?.isVisible()).toBe(true);
    expect(session().dirty).toBe(true);
    act(() => void session().controller.undo());
    expect(api().getColumn('name')?.isVisible()).toBe(false);
  });

  it('exports layouts to a file and imports them, as a copy or a new version', async () => {
    const { session } = await boot(freshStore());
    await act(() => session().saveAs('Risk check'));
    const file = await session().exportFile([session().current!.id, 'global:desk'], false);
    expect(file.layouts.map((l) => l.name)).toEqual(['Risk check', 'Desk default']);

    const { items } = session().previewImport(JSON.stringify(file));
    expect(items[0]!.existing?.name).toBe('Risk check');
    expect(items[1]!.existing).toBeUndefined();
    const described = await session().describeImport(items);
    expect(described[1]!.differences).toEqual([{ kind: 'added', subject: 'Price format', detail: 'bold' }]);

    expect(await session().applyImport(described, ['copy', 'copy'])).toBe(2);
    expect(session().entries.filter((e) => e.scope === 'shared').map((e) => e.name)).toEqual(['Desk default (2)', 'Risk check (2)']);
    expect(() => session().previewImport('{oops')).toThrow(/not JSON/);
    expect(() => session().previewImport(JSON.stringify({ ...file, grid: 'other' }))).toThrow(/"other" grid/);
  });

  it('remembers a default layout and deletes the user’s own layouts', async () => {
    const store = freshStore();
    const { session } = await boot(store);
    await act(() => session().saveAs('Mine'));
    const id = session().current!.id;
    await act(() => session().setDefault(id));
    expect(await store.getMeta('default:blotter')).toBe(id);
    await act(() => session().remove(id));
    expect(session().entries.some((e) => e.id === id)).toBe(false);
    expect(session().current?.name).toBe('Desk default');
  });

  it('shows the layout, its unsaved changes and Save in the main toolbar, and saves a copy from the dialog', async () => {
    const { session, api } = await boot(freshStore());
    const trigger = screen.getByRole('button', { name: 'Layout' });
    expect(trigger.getAttribute('title')).toBe('Layout: Desk default v2. Saved');

    act(() => api().applyColumnState({ state: [{ colId: 'price', sort: 'asc' }] }));
    await waitFor(() => expect(screen.getByText('1 unsaved change')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Save as…' }));
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect((input as HTMLInputElement).value).toBe('Desk default copy');
    fireEvent.change(input, { target: { value: 'Morning' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save layout' }));
    await waitFor(() => expect(trigger.getAttribute('title')).toBe('Layout: Morning v1. Saved'));
    await waitFor(() => expect(session().entries.map((e) => e.name)).toEqual(['Desk default', 'Quiet', 'Morning']));

    // The menu lists global layouts apart from the user's own.
    fireEvent.click(trigger);
    expect(screen.getByRole('group', { name: 'Global, for everyone' }).textContent).toContain('Quiet');
    expect(screen.getByRole('group', { name: 'My layouts' }).textContent).toContain('Morning');
  });
});
