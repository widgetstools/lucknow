import type { LayoutStore } from './layouts/store';
import type { ColDef, ColGroupDef, GridApi, GridOptions, Module } from 'ag-grid-community';
import type { AssistantEvent, ExprColumn, ExprIssue, ExprType, LayoutController, RowExplanation } from '@widgetstools/grid-config';
import type { AssistantSettings } from './assistant';
import type { ComponentType, CSSProperties, ReactNode } from 'react';

/** The five toolbar slots in the grid's head section, top to bottom. */
export type ToolbarId = 'main' | 'format' | 'quickFilter' | 'edit' | 'custom';

/** Which toolbars to show. Every toolbar is shown unless set to `false`. */
export type ToolbarVisibility = Partial<Record<ToolbarId, boolean>>;

export type ColumnDefs<TData = any> = (ColDef<TData> | ColGroupDef<TData>)[];

/** Light or dark. Leave unset to follow the page (a `dark` class on `<html>`). */
export type ColorScheme = 'light' | 'dark';

/** What the column inspector gets from the grid. */
export interface ColumnInspectorProps {
  controller: LayoutController;
  /** Every column in display order, with its grid state. */
  columns: {
    id: string;
    name: string;
    type?: 'text' | 'number' | 'date' | 'boolean';
    hidden?: boolean;
    pinned?: 'left' | 'right' | null;
    width?: number;
  }[];
  colId: string;
  onColumnChange: (colId: string) => void;
  onClose: () => void;
  /** Shows, hides, pins or sizes a column. */
  onColumnState?: (colId: string, patch: { hide?: boolean; pinned?: 'left' | 'right' | null; width?: number }) => void;
  /** What to show on opening; a new object applies again while it is open. */
  request?: StudioRequest;
  /** Checks and previews rule conditions and calculated columns. */
  expressions?: StudioExpressions;
  /** The grid's alert log, and a way to try an alert now. */
  alerts?: StudioAlerts;
  /** The grid's options as they are now, for the Grid options panel. */
  gridOptions?: StudioGridOptions;
  /** The other grids on the page, for a row link: their ids, names and columns. */
  linkable?: () => { id: string; name: string; columns: { id: string; name: string }[] }[];
}

/** One alert that fired, or a warning check on an edit. */
export interface AlertNotice {
  id: number;
  /** The alert that fired; null for an edit warning. */
  alertId: string | null;
  name: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  at: number;
  /** The row it is about. */
  rowId?: string;
  /** A summary of this many notices held back by the toast limit or a pause. */
  count?: number;
}

/** The grid's alerts as the studio sees them. */
export interface StudioAlerts {
  center: { log: readonly AlertNotice[]; subscribe(fn: (n: AlertNotice | null) => void): () => void; clear(): void };
  /** Shows the alert's toast now, for the first row it holds for (or the first row): false when it holds nowhere. */
  test(alertId: string): boolean;
}

/**
 * What the column studio shows when it opens: a group's editor, or the column list with some
 * columns ticked, ready to group.
 */
export interface StudioRequest {
  group?: string;
  list?: boolean;
  pick?: readonly string[];
  /** Rules, alerts, saved filters, grid options (an option to show), or a calculated column (an id to edit, or none for a new one, placed after `after`). */
  section?: 'rules' | 'alerts' | 'calculated' | 'options' | 'filters';
  item?: string;
  after?: string;
}

/** The grid's options as they are now, set by the app, the layout or AG Grid's defaults. */
export interface StudioGridOptions {
  value(name: string): unknown;
}

/** The grid's expressions, as the studio's editors check and preview them. */
export interface StudioExpressions {
  /** The columns an expression can name, calculated ones included. */
  columns(): ExprColumn[];
  check(src: string): { ok: true; expr: { type: ExprType; columns: readonly string[] } } | { ok: false; issues: ExprIssue[] };
  /** A saved rule or calculated column's result: its type, or why it doesn't run. */
  status(kind: 'calc' | 'rule' | 'alert', id: string): { ok: true; expr: { type: ExprType } } | { ok: false; issues: ExprIssue[] } | undefined;
  /** Rows a condition holds for, of all rows. */
  count(src: string): { matches: number; rows: number };
  /** The expression's value in the first rows shown. */
  preview(src: string, n?: number): { label: string; value: unknown }[];
}

/** Something the grid itself can do now, for the command palette. */
export interface PaletteAction {
  id: string;
  label: string;
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

/** What the command palette (⌘K) gets from the grid. */
export interface CommandPaletteProps {
  controller: LayoutController;
  columns: ColumnInspectorProps['columns'];
  /** The focused cell's column. */
  colId?: string;
  actions: readonly PaletteAction[];
  /** Opens the studio on a column, or on rules, alerts, a calculated column or an option. */
  onOpen: (colId?: string, request?: StudioRequest) => void;
  panels: { rules: boolean; alerts: boolean; options: boolean };
  /** Sends the words typed to the assistant, when the grid has one. */
  onAsk?: (prompt: string) => void;
  onClose: () => void;
}

/** What the assistant panel (⌘J) gets from the grid. */
export interface AssistantPanelProps {
  controller: LayoutController;
  title: string;
  layoutName?: string;
  heldBack: readonly string[];
  sample: number;
  ask: (request: { prompt: string; history: unknown[] }, onEvent: (e: AssistantEvent) => void, signal: AbortSignal) => Promise<void>;
  count: (src: string) => { matches: number; rows: number };
  explainRow: () => RowExplanation | null;
  starters: readonly string[];
  prompt?: string;
  onClose: () => void;
}

/** The parts of `@widgetstools/datagrid-studio` the grid uses. */
export interface StudioModule {
  ColumnInspector: ComponentType<ColumnInspectorProps>;
  /** ⌘K. Without it the shortcut does nothing. */
  CommandPalette?: ComponentType<CommandPaletteProps>;
  /** ⌘J, with the `assistant` prop. */
  AssistantPanel?: ComponentType<AssistantPanelProps>;
}

export interface DataGridProps<TData = any> {
  /**
   * Options for AG Grid's `createGrid`, including the initial `rowData` and `columnDefs`. Read once,
   * when the grid is created. After that, change the grid through its API: `api.setGridOption(…)`,
   * `api.applyTransaction(…)` / `applyTransactionAsync(…)` for row updates, and so on.
   */
  gridOptions?: GridOptions<TData>;

  /** Shown at the start of the main toolbar. */
  title?: ReactNode;
  /**
   * Which toolbars to show. All are visible by default; the custom toolbar also needs `children`.
   * Users can change this with the toolbar switcher; passing different values later resets it.
   */
  toolbars?: ToolbarVisibility;
  /** Called when the toolbar switcher shows or hides a toolbar, with every toolbar's visibility. */
  onToolbarsChange?: (visibility: Record<ToolbarId, boolean>) => void;
  /**
   * Show the pill on the grid's top edge that opens a bubble of toolbar switches. Default `true`.
   */
  toolbarSwitcher?: boolean;
  /** Accessible label for the custom toolbar. Default "Custom toolbar". */
  customToolbarLabel?: string;
  /**
   * Content of the fifth, custom toolbar. Use `ToolbarButton` and friends for a matching look,
   * and `useDataGrid()` inside it to reach the grid API.
   */
  children?: ReactNode;

  /**
   * Light or dark for this grid and its toolbars, whatever the page uses. Unset: follows the page,
   * i.e. the `dark` class on `<html>` (shadcn's convention).
   */
  colorScheme?: ColorScheme;
  /** AG Grid modules for this grid. Read once, at creation. Default: `[AllEnterpriseModule]`. */
  modules?: Module[];
  /** AG Grid Enterprise license key, set at creation. Without one the grid shows a watermark. */
  licenseKey?: string;

  /** Creates the row inserted by the edit toolbar's Add button. Default: an empty object. */
  newRow?: () => Partial<TData>;
  /** File name (without extension) for CSV and Excel exports. Default "export". */
  exportFileName?: string;
  /** Called once the grid exists, with its API: the way to drive the grid from outside. */
  onGridReady?: (api: GridApi<TData>) => void;
  /**
   * Called for every alert that fires and every warning a check raises on an edit, after the
   * grid's own toast: send it on to a desktop notification, a sound or your own log.
   */
  onAlert?: (notice: AlertNotice) => void;

  /**
   * Turns on saved layouts: the layout menu in the main toolbar, drafts and versions in IndexedDB.
   * The id names this grid in `seed.json` and in storage, e.g. `orders-blotter`. Read once.
   */
  gridId?: string;
  /**
   * The app's `seed.json` (parsed JSON; checked here). Supplies this grid's global layouts and the
   * layout it opens with, and its columns and options when `gridOptions` has no `columnDefs`. Read once.
   */
  seed?: unknown;
  /** Where layouts are kept. Default: IndexedDB. `false` keeps them in memory only. Read once. */
  layoutStorage?: LayoutStore | false;
  /**
   * Loads Grid Studio, which adds the column inspector ("Customize column…" in the column menu,
   * the Customize button and ⌘I). Loaded the first time it opens, e.g.
   * `studio={() => import('@widgetstools/datagrid-studio')}`. Read once.
   */
  studio?: () => Promise<StudioModule>;
  /**
   * Development only: loads the Grid Studio bridge, so Copilot or Claude Code (through
   * `@widgetstools/grid-mcp`) can read this grid and send it changes, shown as a draft with Apply and
   * Reject. Needs a `gridId`. Load it behind `import.meta.env.DEV` so production bundles leave it out:
   * `bridge={import.meta.env.DEV ? () => import('@widgetstools/datagrid/bridge') : undefined}`. Read once.
   */
  bridge?: () => Promise<{ connectBridge: typeof import('./bridge').connectBridge }>;
  /**
   * The assistant (⌘J): the endpoint the app mounts with `@widgetstools/grid-assistant`, so the API
   * key stays on the server, and the columns it never sees. Needs `studio`. Read once.
   */
  assistant?: AssistantSettings;

  className?: string;
  style?: CSSProperties;
}
