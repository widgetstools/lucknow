import type { Column, GridApi, IRowNode } from 'ag-grid-community';
import { applyEdit, describeEdit, type CompiledExpr, type EditKey, type EditOp, type Layout } from '@widgetstools/grid-config';

import { withValue, type EditingDefs } from './editing';
import type { ExpressionRuntime } from './expressions';

/** Where an edit came from. */
export type EditSource = 'cell' | 'paste' | 'fill' | 'bar' | 'nudge' | 'shortcut' | 'app';

export interface EditCell {
  rowId: string;
  colId: string;
  before: unknown;
  after: unknown;
}

/** One line of the journal: an edit to one cell or many, undone and redone as one. */
export interface JournalEntry {
  id: number;
  time: number;
  source: EditSource;
  /** `Price × 1.01`, `Qty`. */
  what: string;
  cells: readonly EditCell[];
  status: 'done' | 'undone';
}

/** A bulk edit worked out but not yet written: the cells that change, and those that won't, by reason. */
export interface EditPlan {
  what: string;
  cells: EditCell[];
  refused: Record<string, number>;
}

const MAX_ENTRIES = 200;
const AG_SOURCES: Record<string, EditSource> = { edit: 'cell', paste: 'paste', rangeSvc: 'fill' };
/** Values we write ourselves go with this source, so the journal doesn't record them twice. */
const OURS = 'wt-journal';

/**
 * The edit journal and bulk edits. Every change to cell values — typed, pasted, filled, from the
 * edit bar or a key — is one entry with each cell's before and after, undone and redone as one
 * step (⌘Z / Ctrl+Z, ⌘⇧Z / Ctrl+Y while the grid has focus). Undoing writes the before values back
 * in one transaction, so 500 repriced orders come back in one go.
 */
export class EditJournal<TData = any> {
  private list: JournalEntry[] = [];
  /** How many entries are done; those after it can be redone. */
  private done = 0;
  private nextId = 0;
  private listeners = new Set<() => void>();
  private api: GridApi<TData> | null = null;
  private pending: EditCell[] = [];
  private pendingSource: EditSource = 'cell';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private exprs = new Map<string, { version: number; expr: CompiledExpr | null }>();

  constructor(
    private readonly runtime: ExpressionRuntime<TData>,
    private readonly editing: EditingDefs<TData>,
    private readonly layout: () => Layout,
    private readonly columnName: (colId: string) => string,
  ) {}

  get entries(): readonly JournalEntry[] {
    return this.list;
  }
  get undoSize() {
    return this.done;
  }
  get redoSize() {
    return this.list.length - this.done;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private changed() {
    this.list = [...this.list];
    this.listeners.forEach((fn) => fn());
  }

  /** Hears the grid's own edits (typing, paste, fill) and the undo keys while the grid has focus. */
  attach(api: GridApi<TData>, root: HTMLElement): () => void {
    this.api = api;
    const onValue = (e: { source?: string; node: IRowNode<TData>; column: Column; oldValue: unknown; newValue: unknown }) => {
      if (e.source === OURS || e.oldValue === e.newValue || e.node.id == null) return;
      const source = AG_SOURCES[e.source ?? ''] ?? 'app';
      if (this.pending.length && source !== this.pendingSource) this.flush();
      this.pendingSource = source;
      this.pending.push({ rowId: e.node.id, colId: e.column.getColId(), before: e.oldValue, after: e.newValue });
      // A paste or fill sends one event per cell: they make one entry.
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush());
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.target as HTMLElement).closest?.('.ag-root') || api.getEditingCells().length) return;
      if (e.metaKey || e.ctrlKey) {
        if (e.altKey) return;
        const key = e.key.toLowerCase();
        const redo = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey);
        if (key !== 'z' && !redo) return;
        e.preventDefault();
        e.stopPropagation();
        if (redo) this.redo();
        else this.undo();
        return;
      }
      if (e.altKey || !(e.target as HTMLElement).closest('.ag-cell') || !this.press(e.key)) return;
      // The grid would start editing on a letter: the key was ours.
      e.preventDefault();
      e.stopPropagation();
    };
    api.addEventListener('cellValueChanged', onValue as never);
    root.addEventListener('keydown', onKey, true);
    return () => {
      this.flush();
      root.removeEventListener('keydown', onKey, true);
      if (!api.isDestroyed()) api.removeEventListener('cellValueChanged', onValue as never);
      this.api = null;
    };
  }

  private flush() {
    clearTimeout(this.timer);
    if (!this.pending.length) return;
    const cells = this.pending;
    this.pending = [];
    const cols = [...new Set(cells.map((c) => c.colId))];
    const what = cells.length === 1 ? this.columnName(cells[0]!.colId) : `${cells.length} cells in ${cols.map(this.columnName).join(', ')}`;
    this.record(this.pendingSource, what, cells);
  }

  private record(source: EditSource, what: string, cells: EditCell[]) {
    this.list.length = this.done;
    this.list.push({ id: ++this.nextId, time: Date.now(), source, what, cells, status: 'done' });
    if (this.list.length > MAX_ENTRIES) this.list.splice(0, this.list.length - MAX_ENTRIES);
    this.done = this.list.length;
    this.changed();
  }

  /** Writes values in one transaction (rows by id), or cell by cell when the grid has no row ids. */
  private write(cells: readonly EditCell[], pick: 'before' | 'after') {
    const api = this.api;
    if (!api) return;
    if (!api.getGridOption('getRowId')) {
      for (const c of cells) api.getRowNode(c.rowId)?.setDataValue(c.colId, c[pick], OURS);
      return;
    }
    const rows = new Map<string, TData>();
    for (const c of cells) {
      const node = api.getRowNode(c.rowId);
      const def = api.getColumn(c.colId)?.getColDef();
      const row = rows.get(c.rowId) ?? node?.data;
      if (row && def) rows.set(c.rowId, withValue(row, def, c.colId, c[pick]));
    }
    if (rows.size) api.applyTransaction({ update: [...rows.values()] });
  }

  undo(): boolean {
    this.flush();
    const entry = this.list[this.done - 1];
    if (!entry) return false;
    this.write([...entry.cells].reverse(), 'before');
    this.list[--this.done] = { ...entry, status: 'undone' };
    this.changed();
    return true;
  }

  redo(): boolean {
    this.flush();
    const entry = this.list[this.done];
    if (!entry) return false;
    this.write(entry.cells, 'after');
    this.list[this.done++] = { ...entry, status: 'done' };
    this.changed();
    return true;
  }

  /** Undoes this entry and every one after it. */
  undoTo(id: number) {
    const at = this.list.findIndex((e) => e.id === id);
    while (at >= 0 && this.done > at && this.undo());
  }

  /** The cells an edit goes to: a range of more than one cell, else the selected rows in the focused column, else the focused cell. */
  targets(): { node: IRowNode<TData>; column: Column }[] {
    const api = this.api;
    if (!api) return [];
    const out = new Map<string, { node: IRowNode<TData>; column: Column }>();
    const add = (node: IRowNode<TData> | undefined, column: Column | null | undefined) => {
      if (node && column) out.set(`${node.id}\u0000${column.getColId()}`, { node, column });
    };
    for (const r of api.getCellRanges() ?? []) {
      if (!r.startRow || !r.endRow || r.startRow.rowPinned || r.endRow.rowPinned) continue;
      const [a, b] = [r.startRow.rowIndex, r.endRow.rowIndex].sort((x, y) => x - y);
      for (let i = a!; i <= b!; i++) for (const c of r.columns) add(api.getDisplayedRowAtIndex(i), c);
    }
    if (out.size > 1) return [...out.values()];
    const focused = api.getFocusedCell();
    const column = focused?.column ?? [...out.values()][0]?.column;
    const selected = api.getSelectedNodes();
    if (selected.length > 1 && column) {
      out.clear();
      for (const n of selected) add(n, column);
    } else if (!out.size && focused && focused.rowPinned == null) add(api.getDisplayedRowAtIndex(focused.rowIndex), focused.column);
    return [...out.values()];
  }

  /** Works out an edit over the target cells (or those given): what each becomes, and what can't change and why. */
  plan(op: EditOp, value: number | string, targets = this.targets(), what?: string): EditPlan {
    const api = this.api;
    const cells: EditCell[] = [];
    const refused: Record<string, number> = {};
    const refuse = (why: string) => (refused[why] = (refused[why] ?? 0) + 1);
    for (const { node, column } of targets) {
      const colId = column.getColId();
      const def = column.getColDef();
      if (!api || node.group || !node.data || node.id == null) refuse('group or total row');
      else if (!column.isCellEditable(node)) refuse('not editable');
      else if (!def.field && !def.valueSetter) refuse('calculated');
      else {
        const before = api.getCellValue({ rowNode: node, colKey: column });
        const r = applyEdit(op, before, value);
        const why = 'refused' in r ? r.refused : this.editing.refusal(colId, def, node.data, r.value);
        if (why) refuse(why);
        else if ('value' in r && r.value !== before) cells.push({ rowId: node.id, colId, before, after: r.value });
      }
    }
    const cols = [...new Set(targets.map((t) => t.column.getColId()))];
    return { what: what ?? `${cols.length ? cols.map(this.columnName).join(', ') : 'Cells'} ${describeEdit(op, value)}`, cells, refused };
  }

  /** Writes a plan's cells as one entry. */
  apply(plan: EditPlan, source: EditSource = 'bar') {
    if (!plan.cells.length) return;
    this.flush();
    this.write(plan.cells, 'after');
    this.record(source, plan.what, plan.cells);
  }

  /** Runs the edit keys bound to a key on the target cells; `true` when one applied to them. */
  press(key: string): boolean {
    const upper = key.length === 1 ? key.toUpperCase() : '';
    const keys = (this.layout().edit?.keys ?? []).filter((k) => !k.off && k.key === upper);
    if (!keys.length) return false;
    const targets = this.targets();
    const plans = keys.flatMap((k) => {
      const mine = targets.filter((t) => this.binds(k, t.node, t.column));
      return mine.length ? [this.plan(k.op, k.value, mine, `${upper} ${describeEdit(k.op, k.value)}`)] : [];
    });
    if (!plans.length) return false;
    this.apply({ what: plans[0]!.what, cells: plans.flatMap((p) => p.cells), refused: {} }, upper === '+' || upper === '-' ? 'nudge' : 'shortcut');
    return true;
  }

  private binds(k: EditKey, node: IRowNode<TData>, column: Column): boolean {
    const colId = column.getColId();
    if (k.columns ? !k.columns.includes(colId) : typeof this.api?.getCellValue({ rowNode: node, colKey: column }) !== 'number') return false;
    if (!k.when || !node.data) return true;
    let hit = this.exprs.get(k.when);
    if (!hit || hit.version !== this.runtime.version) {
      const r = this.runtime.check(k.when);
      this.exprs.set(k.when, (hit = { version: this.runtime.version, expr: r.ok ? r.expr : null }));
    }
    return hit.expr?.run(node.data) === true;
  }
}
