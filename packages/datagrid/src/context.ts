import type { GridApi } from 'ag-grid-community';
import { createContext, useContext } from 'react';

import type { AlertCenter } from './alerts';
import type { EditJournal } from './edits';
import type { FormatStore } from './format';
import type { RowViews } from './views';
import type { LayoutSession } from './layouts/session';
import type { StudioRequest } from './types';

export interface DataGridContextValue<TData = any> {
  /** The grid API, or `null` until the grid has been created. */
  api: GridApi<TData> | null;
  /** Per-column formats used by the format toolbar. */
  formats: FormatStore;
  /** Saved layouts (the layout menu), or `null` when the grid has no `gridId`. */
  layouts: LayoutSession | null;
  /** Every cell edit with its before and after, undo and redo, and bulk edits over the selection. */
  journal: EditJournal<TData>;
  /** Alert notices: the log, unread count, pause, and the toasts they let through. */
  alerts: AlertCenter;
  /** Saved filters (pills): which are on, their live counts, and toggling them; and the row link. */
  views: RowViews<TData>;
  /** Creates the row the edit toolbar's Add button inserts (the `newRow` prop, or `{}`). */
  newRow: () => Partial<TData>;
  /**
   * Opens the column inspector on a column (default: the focused cell's column), and optionally on
   * a group or the column list; `null` when the grid has no `studio`.
   */
  openInspector: ((colId?: string, request?: StudioRequest) => void) | null;
  /** Opens the assistant, with words to send at once; `null` without the `assistant` prop. */
  openAssistant: ((prompt?: string) => void) | null;
  /** File name for exports, read from the latest `exportFileName` prop. */
  readonly exportFileName: string;
}

export const DataGridContext = createContext<DataGridContextValue | null>(null);

/** Access the grid from any component rendered inside `<DataGrid>`, such as a custom toolbar. */
export function useDataGrid<TData = any>(): DataGridContextValue<TData> {
  const ctx = useContext(DataGridContext);
  if (!ctx) {
    throw new Error('useDataGrid() must be called inside <DataGrid>.');
  }
  return ctx as DataGridContextValue<TData>;
}
