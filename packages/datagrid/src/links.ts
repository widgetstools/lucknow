import type { CellFocusedEvent, GridApi, IRowNode } from 'ag-grid-community';

/** A grid on the page that others can follow: its id, the name people see, and its columns. */
export interface LinkableGrid {
  id: string;
  name: string;
  columns: { id: string; name: string }[];
}

/** The row picked in a grid: its values read through that grid, calculated columns included. */
export interface PickedRow {
  node: IRowNode;
  value(colId: string): unknown;
}

interface Entry {
  name: string;
  api: GridApi;
  row: PickedRow | null;
}

/**
 * The grids on the page, by `gridId`, and the row last focused in each (a click, or the arrow keys).
 * A grid whose layout has a `link` follows another grid's row through here.
 */
export class GridLinks {
  private grids = new Map<string, Entry>();
  private listeners = new Set<(gridId: string) => void>();

  /** Adds a grid; it publishes its focused row until the returned function takes it off. */
  register(id: string, name: string, api: GridApi): () => void {
    const entry: Entry = { name, api, row: null };
    this.grids.set(id, entry);
    const onFocus = (e: CellFocusedEvent) => {
      const node: IRowNode | undefined = e.rowIndex == null || e.rowPinned ? undefined : api.getDisplayedRowAtIndex(e.rowIndex);
      if (!node?.data || node.group || node === entry.row?.node) return;
      entry.row = { node, value: (colId) => api.getCellValue({ rowNode: node, colKey: colId }) };
      this.emit(id);
    };
    api.addEventListener('cellFocused', onFocus);
    this.emit(id);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener('cellFocused', onFocus);
      if (this.grids.get(id) !== entry) return;
      this.grids.delete(id);
      this.emit(id);
    };
  }

  /** The row picked in a grid, or null before one is (or when the grid isn't on the page). */
  row(id: string): PickedRow | null {
    return this.grids.get(id)?.row ?? null;
  }

  name(id: string): string | undefined {
    return this.grids.get(id)?.name;
  }

  /** Every grid on the page, with its columns as its header shows them. */
  list(): LinkableGrid[] {
    return [...this.grids].flatMap(([id, { name, api }]) =>
      api.isDestroyed() ? [] : [{ id, name, columns: (api.getColumns() ?? []).map((c) => ({ id: c.getColId(), name: api.getDisplayNameForColumn(c, 'header') ?? c.getColId() })) }],
    );
  }

  /** Hears the id of a grid whose picked row changed, or that came or went. */
  subscribe(fn: (gridId: string) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit(id: string) {
    for (const fn of this.listeners) fn(id);
  }
}

/** The page's grids: every `<DataGrid>` with a `gridId` registers here. */
export const gridLinks = new GridLinks();
