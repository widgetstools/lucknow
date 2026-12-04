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
  /** Rules, or a calculated column: an id to edit, or `new` (placed after `after`). */
  section?: 'rules' | 'calculated';
  item?: string;
  after?: string;
}

/** The grid's expressions, as the studio's editors check and preview them. */
export interface StudioExpressions {
  /** The columns an expression can name, calculated ones included. */
  columns(): ExprColumn[];
  check(src: string): { ok: true; expr: { type: ExprType } } | { ok: false; issues: ExprIssue[] };
  /** A saved rule or calculated column's result: its type, or why it doesn't run. */
  status(kind: 'calc' | 'rule', id: string): { ok: true; expr: { type: ExprType } } | { ok: false; issues: ExprIssue[] } | undefined;
  /** Rows a condition holds for, of all rows. */
  count(src: string): { matches: number; rows: number };
  /** The expression's value in the first rows shown. */
  preview(src: string, n?: number): { label: string; value: unknown }[];
}

/** What the editor shows: one column, or one group. */
export type StudioSelection = { kind: 'column'; id: string } | { kind: 'group'; id: string };
