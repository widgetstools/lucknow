import type { ExprColumn, ExprIssue, ExprType } from '@widgetstools/grid-config';

export interface InspectorColumn {
  id: string;
  /** The column's own name, before any label from the layout. */
  name: string;
  type?: 'text' | 'number' | 'date' | 'boolean';
  /** Grid state, shown and changed in the column list. */
  hidden?: boolean;
  pinned?: 'left' | 'right' | null;
  width?: number;
}

/** A change to one column's grid state: shown or hidden, pinned, width. */
export interface ColumnStatePatch {
  hide?: boolean;
  pinned?: 'left' | 'right' | null;
  width?: number;
}

/**
 * What to show when the grid opens the studio: a group's editor, or the column list with some
 * columns ticked, ready to group. A new request (a new object) applies again while it is open.
 */
export interface StudioRequest {
  group?: string;
  list?: boolean;
  pick?: readonly string[];
  /** Rules, alerts, grid options (an option to show), or a calculated column (an id to edit, or none for a new one, placed after `after`). */
  section?: 'rules' | 'alerts' | 'calculated' | 'options' | 'filters';
  item?: string;
  after?: string;
}

/** Another grid on the page that a row link can follow. */
export interface LinkableGrid {
  id: string;
  name: string;
  columns: { id: string; name: string }[];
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

/** What the editor shows: one column, or one group. */
export type StudioSelection = { kind: 'column'; id: string } | { kind: 'group'; id: string };

/** One alert that fired, or a warning check on an edit. */
export interface AlertNotice {
  id: number;
  /** The alert that fired; null for an edit warning or a test. */
  alertId: string | null;
  name: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  at: number;
  rowId?: string;
}

/** The grid's alerts as the studio sees them: the log, and a way to try one now. */
export interface StudioAlerts {
  center: { log: readonly AlertNotice[]; subscribe(fn: (n: AlertNotice | null) => void): () => void; clear(): void };
  test(alertId: string): boolean;
}
