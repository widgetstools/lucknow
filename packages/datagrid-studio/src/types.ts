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

/** What the editor shows: one column, or one group. */
export type StudioSelection = { kind: 'column'; id: string } | { kind: 'group'; id: string };
