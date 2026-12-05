import { sameJson } from './format';
import { changedColumns, emptyLayout, parseLayout, type Layout } from './layout';
import { applyOp, explainOp, opSchema, type ExplainContext, type Op } from './ops';

/** What one change did: the operations behind it, the columns it touched, and its label. */
export interface LayoutChange {
  layout: Layout;
  previous: Layout;
  /** Columns whose settings differ, by identity: the only ones the grid needs to refresh. */
  columns: string[];
  /** Plain-words label, e.g. "Price and Qty: bold". */
  label: string;
  /**
   * Why the layout changed. `replace` swaps in a whole layout as one undo step (restoring a
   * version); `load` opens another layout; `save` records the draft as saved.
   */
  reason: 'apply' | 'undo' | 'redo' | 'discard' | 'replace' | 'load' | 'save';
}

interface HistoryEntry {
  layout: Layout;
  label: string;
}

export interface LayoutControllerOptions {
  /** The saved layout the draft starts from. */
  saved?: Layout;
  /** How many undo steps to keep. */
  historyLimit?: number;
  /** Display names for labels; defaults to the column id. */
  columnName?: ExplainContext['columnName'];
}

/**
 * Owns one grid's layout: the saved version, the working draft, and undo/redo.
 *
 * Layouts are immutable, so undo keeps whole snapshots: each costs only the parts that changed,
 * and restoring one is exact. Nothing here touches the grid or React; the grid binding listens
 * and applies `change.columns`.
 */
export class LayoutController {
  private savedLayout: Layout;
  private draft: Layout;
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private listeners = new Set<(change: LayoutChange) => void>();
  private versionNumber = 0;
  private readonly limit: number;

  columnName: ExplainContext['columnName'];

  constructor(options: LayoutControllerOptions = {}) {
    this.savedLayout = options.saved ?? emptyLayout();
    this.draft = this.savedLayout;
    this.limit = options.historyLimit ?? 100;
    this.columnName = options.columnName;
  }

  /** The working layout, including unsaved changes. */
  get layout(): Layout {
    return this.draft;
  }

  get saved(): Layout {
    return this.savedLayout;
  }

  /** True when the draft differs from the saved layout. */
  get dirty(): boolean {
    return this.draft !== this.savedLayout;
  }

  /** Increases on every change: a cheap snapshot for `useSyncExternalStore`. */
  get version(): number {
    return this.versionNumber;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Label of the change undo would reverse, e.g. "Price: bold". */
  get undoLabel(): string | undefined {
    return this.past.at(-1)?.label;
  }

  get redoLabel(): string | undefined {
    return this.future.at(-1)?.label;
  }

  /** Explains an operation using this grid's column, group, rule and calculated column names. */
  explain(op: Op): string {
    const d = this.draft;
    return explainOp(op, {
      columnName: (id) => d.calculated?.[id]?.name ?? this.columnName?.(id),
      groupName: (id) => d.groups?.[id]?.label,
      ruleName: (id) => d.rules?.find((r) => r.id === id)?.name,
      calcName: (id) => d.calculated?.[id]?.name,
      alertName: (id) => d.alerts?.find((a) => a.id === id)?.name,
      templateName: (id) => d.templates?.[id]?.name,
      viewName: (id) => d.views?.find((v) => v.id === id)?.name,
    });
  }

  /**
   * Applies operations as one undo step. Each is checked first, so operations from files, MCP or
   * the assistant are safe to pass straight in. Returns the change, or `undefined` when the
   * operations changed nothing (no undo step is added and no one is notified).
   */
  apply(ops: Op | readonly Op[], label?: string): LayoutChange | undefined {
    const list = (Array.isArray(ops) ? ops : [ops]).map((op) => opSchema.parse(op) as Op);
    if (!list.length) return undefined;
    const next = list.reduce(applyOp, this.draft);
    if (next === this.draft) return undefined;
    const text = label ?? (list.length === 1 ? this.explain(list[0]!) : `${list.length} changes`);
    this.past.push({ layout: this.draft, label: text });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return this.commit(next, text, 'apply');
  }

  undo(): LayoutChange | undefined {
    const entry = this.past.pop();
    if (!entry) return undefined;
    this.future.push({ layout: this.draft, label: entry.label });
    return this.commit(entry.layout, entry.label, 'undo');
  }

  redo(): LayoutChange | undefined {
    const entry = this.future.pop();
    if (!entry) return undefined;
    this.past.push({ layout: this.draft, label: entry.label });
    return this.commit(entry.layout, entry.label, 'redo');
  }

  /** Drops unsaved changes. It is itself undoable, so a slip costs nothing. */
  discard(): LayoutChange | undefined {
    if (!this.dirty) return undefined;
    this.past.push({ layout: this.draft, label: 'Discard changes' });
    this.future = [];
    return this.commit(this.savedLayout, 'Discard changes', 'discard');
  }

  /**
   * Swaps in a whole layout as one undo step, e.g. restoring an earlier version. The layout is
   * checked first. Returns `undefined` when it is the same as the draft.
   *
   * With `amend`, a replace with the same label as the last undo step changes that step instead of
   * adding one, and one that puts back the layout from before it removes the step: a preview can be
   * shown, changed and taken back without leaving anything to undo.
   */
  replace(input: unknown, label: string, amend = false): LayoutChange | undefined {
    const layout = parseLayout(input);
    if (sameJson(layout, this.draft)) return undefined;
    const last = this.past.at(-1);
    if (amend && last?.label === label && !this.future.length) {
      if (!sameJson(layout, last.layout)) return this.commit(layout, label, 'replace');
      this.past.pop();
      return this.commit(last.layout, label, 'replace');
    }
    this.past.push({ layout: this.draft, label });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return this.commit(layout, label, 'replace');
  }

  /**
   * Records a layout as saved (after it has been written to storage). Pass the layout that was
   * written when saving added to the draft, e.g. the grid's column state captured at save time;
   * undo steps then keep that state rather than jumping the columns back.
   */
  markSaved(layout: Layout = this.draft): LayoutChange {
    const oldState = this.draft.state;
    if (layout.state !== oldState) {
      const rebase = (e: HistoryEntry): HistoryEntry =>
        e.layout.state === oldState ? { ...e, layout: { ...e.layout, state: layout.state } } : e;
      this.past = this.past.map(rebase);
      this.future = this.future.map(rebase);
    }
    this.savedLayout = layout;
    return this.commit(layout, 'Saved', 'save', true);
  }

  /**
   * Opens another layout: `saved` is its saved version, `draft` any unsaved changes kept from
   * before. Both are checked. Clears history.
   */
  load(saved: unknown, draft?: unknown): LayoutChange {
    const layout = parseLayout(saved);
    this.savedLayout = layout;
    this.past = [];
    this.future = [];
    return this.commit(draft === undefined ? layout : parseLayout(draft), 'Load layout', 'load', true);
  }

  /** Listens for changes; returns the unsubscribe function. */
  subscribe = (listener: (change: LayoutChange) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns `version`; shaped for `useSyncExternalStore`. */
  getVersion = (): number => this.versionNumber;

  private commit(next: Layout, label: string, reason: LayoutChange['reason'], force = false): LayoutChange {
    const change: LayoutChange = {
      layout: next,
      previous: this.draft,
      columns: changedColumns(this.draft, next),
      label,
      reason,
    };
    this.draft = next;
    this.versionNumber++;
    if (force || change.previous !== next) this.emit(change);
    return change;
  }

  private emit(change: LayoutChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }
}
