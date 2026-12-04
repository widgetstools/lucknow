import type { GridApi, GridOptions, RowHeightParams } from 'ag-grid-community';
import { optionKind, sameJson, type CompiledExpr, type Layout, type OptionValue } from '@widgetstools/grid-config';

import type { ExpressionRuntime } from './expressions';

type Options = Record<string, unknown>;

/**
 * The layout's grid options, applied through the grid API: `setGridOption` for options the grid
 * reads at any time, and a rebuild (the grid made again with its rows and state) for options it
 * only reads at creation. Clearing an option puts the app's own value back. Expression options
 * (getRowHeight) become functions over the row, compiled against the grid's columns.
 */
export class OptionSync<TData = any> {
  /** What the grid has now from the layout, by name, as layout values. */
  private applied: Readonly<Record<string, OptionValue>> = {};
  private compiled = new Map<string, { src: string; version: number; expr: CompiledExpr | null }>();

  constructor(
    private readonly layout: () => Layout,
    private readonly runtime: ExpressionRuntime<TData>,
  ) {}

  /** A layout value as the grid takes it. */
  private gridValue(name: string, value: OptionValue | undefined, own: Options): unknown {
    if (value === undefined) return own[name];
    if (optionKind(name)?.kind !== 'expression' || typeof value !== 'string') return value;
    const expr = () => {
      let hit = this.compiled.get(name);
      if (!hit || hit.src !== value || hit.version !== this.runtime.version) {
        const r = this.runtime.check(value);
        hit = { src: value, version: this.runtime.version, expr: r.ok ? r.expr : null };
        this.compiled.set(name, hit);
      }
      return hit.expr;
    };
    // getRowHeight: a number of pixels, or the default height for anything else.
    return (p: RowHeightParams<TData>) => {
      const v = p.data ? expr()?.run(p.data) : undefined;
      return typeof v === 'number' && v > 0 ? Math.min(v, 2000) : undefined;
    };
  }

  /** The layout's options as grid options, for creating the grid. */
  creationOptions(own: GridOptions<TData>): Partial<GridOptions<TData>> {
    this.applied = this.layout().options ?? {};
    return Object.fromEntries(Object.entries(this.applied).map(([n, v]) => [n, this.gridValue(n, v, own as Options)])) as Partial<GridOptions<TData>>;
  }

  /**
   * Follows the layout: sets what changed, and calls `rebuild` (once, and no more) when an option the
   * grid only reads at creation changed. Returns the function that stops it.
   */
  attach(api: GridApi<TData>, own: GridOptions<TData>, subscribe: (fn: () => void) => () => void, rebuild: () => void): () => void {
    let rebuilding = false;
    const sync = () => {
      if (rebuilding || api.isDestroyed()) return;
      const next = this.layout().options ?? {};
      if (next === this.applied) return;
      const names = [...new Set([...Object.keys(this.applied), ...Object.keys(next)])].filter((n) => !sameJson(this.applied[n], next[n]));
      if (!names.length) return;
      if (names.some((n) => optionKind(n)?.initial)) {
        rebuilding = true;
        rebuild();
        return;
      }
      this.applied = next;
      let heights = false;
      for (const n of names) {
        api.setGridOption(n as never, this.gridValue(n, next[n], own as Options) as never);
        if (n === 'getRowHeight' || n === 'rowHeight') heights = true;
      }
      if (heights) api.resetRowHeights();
    };
    // A recompile (new columns) gives getRowHeight a new reading: measure the rows again.
    const offCompile = this.runtime.onCompile(() => !api.isDestroyed() && this.applied.getRowHeight !== undefined && api.resetRowHeights());
    const unsubscribe = subscribe(sync);
    return () => {
      unsubscribe();
      offCompile();
    };
  }
}
