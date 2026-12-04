import type { GridApi, IRowNode } from 'ag-grid-community';
import type { CompiledExpr, Layout } from '@widgetstools/grid-config';

import type { ExpressionRuntime } from './expressions';

/** How often the pills' counts follow live updates, at most. */
const COUNT_EVERY_MS = 250;

/**
 * Saved filters (the layout's `views`, shown as pills) and row rules, on the grid's external
 * filter: a row shows when it matches every pill that is on and no exclude rule holds for it.
 * Delete rules take rows out of the grid as they arrive or change to match. The pills' counts are
 * of all rows, whatever else filters, and follow live updates (four times a second at most).
 * The app's own `isExternalFilterPresent` / `doesExternalFilterPass` still apply.
 */
export class RowViews<TData = any> {
  private active = new Set<string>();
  private counts = new Map<string, number>();
  private listeners = new Set<() => void>();
  private exprs = new Map<string, { version: number; expr: CompiledExpr | null }>();
  private api: GridApi<TData> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private version = 0;
  /** Filters the grid again when what it filters by changed. */
  private refilter = () => {};

  constructor(
    private readonly runtime: ExpressionRuntime<TData>,
    private readonly layout: () => Layout,
  ) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  /** Changes whenever a pill turns on or off or a count changes. */
  getVersion = () => this.version;
  private changed() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  isOn = (id: string) => this.active.has(id);
  count = (id: string) => this.counts.get(id);

  /** Turns a pill on or off. */
  toggle(id: string, on = !this.active.has(id)) {
    if (on === this.active.has(id)) return;
    if (on) this.active.add(id);
    else this.active.delete(id);
    this.refilter();
    this.changed();
  }

  private compiled(src: string): CompiledExpr | null {
    let hit = this.exprs.get(src);
    if (!hit || hit.version !== this.runtime.version) {
      const r = this.runtime.check(src);
      this.exprs.set(src, (hit = { version: this.runtime.version, expr: r.ok ? r.expr : null }));
    }
    return hit.expr;
  }

  /** The conditions a row must pass now: pills that are on, and exclude rules (negated). */
  private filters(): { must: CompiledExpr[]; not: CompiledExpr[] } {
    const layout = this.layout();
    const must = (layout.views ?? []).filter((v) => this.active.has(v.id)).flatMap((v) => this.compiled(v.when) ?? []);
    const not = (layout.rules ?? []).filter((r) => r.target === 'exclude' && !r.off).flatMap((r) => this.compiled(r.when) ?? []);
    return { must, not };
  }

  private passes(row: TData, f = this.filters()) {
    return f.must.every((e) => e.run(row) === true) && !f.not.some((e) => e.run(row) === true);
  }

  /** Counts every pill's rows now. */
  recount() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const api = this.api;
    if (!api) return;
    const views = (this.layout().views ?? []).map((v) => ({ id: v.id, expr: this.compiled(v.when) }));
    const counts = new Map(views.map((v) => [v.id, 0]));
    if (views.length) {
      api.forEachNode((n) => {
        if (!n.data) return;
        for (const v of views) if (v.expr?.run(n.data) === true) counts.set(v.id, counts.get(v.id)! + 1);
      });
    }
    const same = counts.size === this.counts.size && [...counts].every(([k, v]) => this.counts.get(k) === v);
    this.counts = counts;
    if (!same) this.changed();
  }

  private soon() {
    this.timer ??= setTimeout(() => this.recount(), COUNT_EVERY_MS);
  }

  attach(api: GridApi<TData>, subscribe: (fn: () => void) => () => void): () => void {
    this.api = api;
    const ownPresent = api.getGridOption('isExternalFilterPresent');
    const ownPasses = api.getGridOption('doesExternalFilterPass');
    let current = this.filters();
    const present = () => current.must.length + current.not.length > 0;
    // The grid asks whether a filter is present before each filtering pass: the app's answer is kept for the pass.
    let ownOn = false;
    api.setGridOption('isExternalFilterPresent', (p) => (ownOn = !!ownPresent?.(p)) || present());
    api.setGridOption('doesExternalFilterPass', (node: IRowNode<TData>) => (!present() || (!!node.data && this.passes(node.data, current))) && (!ownOn || !!ownPasses?.(node)));

    // The filters as the layout and the pills say now; the grid filters again when they change.
    let seen = '';
    this.refilter = () => {
      const layout = this.layout();
      const ids = new Set((layout.views ?? []).map((v) => v.id));
      for (const id of this.active) if (!ids.has(id)) this.active.delete(id);
      const key = JSON.stringify([[...this.active], this.runtime.version, layout.views, layout.rules?.filter((r) => r.target === 'exclude' && !r.off)]);
      if (key === seen) return;
      seen = key;
      current = this.filters();
      api.onFilterChanged();
      this.recount();
    };

    const deleting = () => (this.layout().rules ?? []).filter((r) => r.target === 'delete' && !r.off).flatMap((r) => this.compiled(r.when) ?? []);
    const unhearBatch = this.runtime.onBatch((b) => {
      this.soon();
      const rules = deleting();
      if (!rules.length) return;
      const gone = b.rows.filter((row) => rules.some((e) => e.run(row) === true));
      // After the transaction that brought them in has finished.
      if (gone.length) queueMicrotask(() => !api.isDestroyed() && api.applyTransaction({ remove: gone }));
    });
    const unsubscribe = subscribe(this.refilter);
    this.refilter();

    return () => {
      clearTimeout(this.timer);
      this.timer = undefined;
      unsubscribe();
      unhearBatch();
      this.refilter = () => {};
      if (!api.isDestroyed()) {
        api.setGridOption('isExternalFilterPresent', ownPresent);
        api.setGridOption('doesExternalFilterPass', ownPasses);
      }
      this.api = null;
    };
  }
}
