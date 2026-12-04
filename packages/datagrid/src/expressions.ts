import type { CellClassParams, ColDef, ColGroupDef, GridApi, IRowNode, RowClassParams } from 'ag-grid-community';
import { AggregateEngine, compileExpr, ExprError, type CompiledExpr, type ExprColumn, type ExprIssue, type ExprType, type Layout, type Rule } from '@widgetstools/grid-config';

import { cellStyleOf } from './format';

type Def<TData> = ColDef<TData> | ColGroupDef<TData>;
const isGroup = <TData>(d: Def<TData>): d is ColGroupDef<TData> => 'children' in d && Array.isArray(d.children);
/** Marks the definitions of calculated columns, so they can be told apart from the app's. */
const CALCULATED = 'wtCalculated';

/** What a calculated column or rule compiled to: something to run, or the mistakes. */
export type Compiled = { ok: true; expr: CompiledExpr } | { ok: false; issues: ExprIssue[] };

const CELL_DATA_TYPE: Record<ExprType, ColDef['cellDataType']> = { number: 'number', text: 'text', boolean: 'boolean', date: 'date', any: false };

/** A rule's look as CSS declarations, each `!important` so it wins over the column's own style. */
function css(style: Rule['style']): string {
  return Object.entries(cellStyleOf(style, undefined))
    .filter(([, v]) => v !== '' && v !== undefined)
    .map(([k, v]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${v} !important;`)
    .join(' ');
}

let nextScope = 0;

/**
 * Calculated columns and rules for one grid: compiles them against the grid's columns, keeps the
 * book's aggregates up to date by delta from each transaction, and refreshes only what an
 * aggregate's change touches. Rule looks live in one stylesheet scoped to the grid; cell and row
 * rules switch classes on through class rules, header rules write their header's selector in.
 */
export class ExpressionRuntime<TData = any> {
  private api: GridApi<TData> | null = null;
  private engine: AggregateEngine<TData> | null = null;
  readonly scope = `r${++nextScope}`;
  private sheet: HTMLStyleElement | null = null;
  private seen = { calculated: undefined as Layout['calculated'], rules: undefined as Layout['rules'], columns: '' };
  private calcs = new Map<string, Compiled>();
  private rules = new Map<string, Compiled>();
  /** Per column: class name → rule predicate, the same objects until the rules change. */
  private cellRules = new Map<string, Record<string, (p: CellClassParams<TData>) => boolean>>();
  private rowRules: Record<string, (p: RowClassParams<TData>) => boolean> = {};
  private ownRowRules: Record<string, unknown> = {};
  private headerOn = new Set<string>();
  /** Value getters per calculated column, made once per expression so definitions keep their identity. */
  private getters = new Map<string, { src: string; fn: ColDef<TData>['valueGetter'] }>();
  private pending = new Set<string>();
  private frame = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private ids = new WeakMap<object, string>();
  private nextId = 0;
  /** Set when the rules or calculated columns were recompiled and the grid hasn't been repainted. */
  private stale = false;

  constructor(private readonly layoutOf: () => Layout) {}

  /* ───────────── Compiling ───────────── */

  /** The columns expressions can name: the grid's, then the calculated ones. */
  columns(): ExprColumn[] {
    const api = this.api;
    const out: ExprColumn[] = [];
    const calculated = this.layoutOf().calculated ?? {};
    for (const c of api?.getColumns() ?? []) {
      const id = c.getColId();
      if (calculated[id]) continue;
      const def = c.getColDef();
      const t = def.cellDataType;
      const numeric = t === 'number' || (Array.isArray(def.type) ? def.type.includes('numericColumn') : def.type === 'numericColumn');
      out.push({
        id,
        name: api!.getDisplayNameForColumn(c, 'header') ?? id,
        type: numeric ? 'number' : t === 'text' || t === 'boolean' ? t : t === 'date' || t === 'dateString' ? 'date' : 'any',
      });
    }
    for (const [id, calc] of Object.entries(calculated)) {
      const r = this.calcs.get(id);
      out.push({ id, name: calc.name, type: r?.ok ? r.expr.type : 'any' });
    }
    return out;
  }

  /** A column's value in a row: a calculated column runs, the rest read their field or getter. */
  value = (colId: string, row: TData): unknown => {
    const calc = this.calcs.get(colId);
    if (calc) return calc.ok ? calc.expr.run(row) : new ExprError('#VALUE!');
    const column = this.api?.getColumn(colId);
    const def = column?.getColDef();
    if (def?.field) return def.field.split('.').reduce<any>((o, k) => o?.[k], row);
    if (typeof def?.valueGetter === 'function') {
      return def.valueGetter({
        data: row,
        colDef: def,
        column: column!,
        api: this.api!,
        context: this.api!.getGridOption('context'),
        node: null,
        getValue: (id: string) => this.value(id, row),
      } as never);
    }
    return (row as Record<string, unknown> | null)?.[colId];
  };

  private env() {
    return {
      columns: this.columns(),
      value: this.value,
      aggregates: this.engine ?? undefined,
      row: { index: (row: TData) => this.node(row)?.rowIndex ?? -1, selected: (row: TData) => !!this.node(row)?.isSelected() },
    };
  }

  private node(row: TData): IRowNode<TData> | undefined {
    return this.api?.getRowNode(this.id(row));
  }

  /** Checks an expression against this grid's columns without keeping it, for the editor. */
  check(src: string): Compiled {
    const r = compileExpr<TData>(src, this.env());
    return r.ok ? { ok: true, expr: r } : { ok: false, issues: r.issues };
  }

  /** Recompiles when the layout's calculated columns or rules (or the grid's columns) changed. */
  private compile(): boolean {
    const layout = this.layoutOf();
    const columnsKey = (this.api?.getColumns() ?? []).map((c) => c.getColId()).join('|');
    if (layout.calculated === this.seen.calculated && layout.rules === this.seen.rules && columnsKey === this.seen.columns) return false;
    this.seen = { calculated: layout.calculated, rules: layout.rules, columns: columnsKey };

    // Calculated columns may use each other: compile in dependency order, and a cycle is an error.
    this.calcs.clear();
    const calculated = layout.calculated ?? {};
    const pending = new Map(Object.entries(calculated));
    for (let round = 0; pending.size && round <= Object.keys(calculated).length; round++) {
      for (const [id, calc] of pending) {
        const r = compileExpr<TData>(calc.expression, this.env());
        const waiting = r.ok && r.columns.some((c) => pending.has(c) && c !== id);
        if (waiting) continue;
        if (r.ok && r.columns.includes(id)) this.calcs.set(id, { ok: false, issues: [{ from: 0, to: calc.expression.length, message: `${calc.name} uses itself` }] });
        else this.calcs.set(id, r.ok ? { ok: true, expr: r } : { ok: false, issues: r.issues });
        pending.delete(id);
      }
    }
    for (const [id, calc] of pending) {
      this.calcs.set(id, {
        ok: false,
        issues: [
          {
            from: 0,
            to: calc.expression.length,
            message: `${calc.name} and ${[...pending.keys()]
              .filter((x) => x !== id)
              .map((x) => calculated[x]!.name)
              .join(', ')} use each other`,
          },
        ],
      });
    }

    this.rules.clear();
    for (const rule of layout.rules ?? []) {
      const r = this.check(rule.when);
      const usesRow = r.ok && r.expr.columns.length > 0;
      this.rules.set(
        rule.id,
        rule.target === 'header' && usesRow ? { ok: false, issues: [{ from: 0, to: rule.when.length, message: 'A header rule can’t read a row: use aggregates such as SUM([Notional])' }] } : r,
      );
    }
    this.buildRules(layout.rules ?? []);
    this.engine?.retain(this.allExprs().flatMap((e) => e.aggregates));
    this.timer && clearInterval(this.timer);
    this.timer = this.allExprs().some((e) => e.volatile) ? setInterval(() => this.refresh(['*volatile']), 1000) : undefined;
    this.stale = true;
    return true;
  }

  private allExprs(): CompiledExpr[] {
    return [...this.calcs.values(), ...this.rules.values()].flatMap((c) => (c.ok ? [c.expr] : []));
  }

  /** The result of a compiled rule or calculated column, or its mistakes, for the studio. */
  status(kind: 'calc' | 'rule', id: string): Compiled | undefined {
    this.compile();
    return (kind === 'calc' ? this.calcs : this.rules).get(id);
  }

  /** How many rows a rule matches now, for its live count. */
  matches(ruleId: string): number {
    const r = this.status('rule', ruleId);
    return r?.ok ? this.count(r.expr).matches : 0;
  }

  /** How many rows a condition holds for, out of how many, for the editor's live count. */
  count(src: string | CompiledExpr): { matches: number; rows: number } {
    const expr = typeof src === 'string' ? this.check(src) : { ok: true as const, expr: src };
    let matches = 0;
    let rows = 0;
    this.api?.forEachNode((node) => {
      if (!node.data) return;
      rows++;
      if (expr.ok && expr.expr.run(node.data) === true) matches++;
    });
    return { matches, rows };
  }

  /** An expression's value in the first rows the grid shows, for the editor's preview. */
  preview(src: string, n = 3): { label: string; value: unknown }[] {
    const r = this.check(src);
    const out: { label: string; value: unknown }[] = [];
    const api = this.api;
    if (!r.ok || !api) return out;
    // Each row named by the first column shown, such as its symbol.
    const first = api.getAllDisplayedColumns()[0]?.getColId();
    for (let i = 0; out.length < n && i < api.getDisplayedRowCount(); i++) {
      const data = api.getDisplayedRowAtIndex(i)?.data;
      if (data) out.push({ label: first ? String(this.value(first, data) ?? '') : `Row ${i + 1}`, value: r.expr.run(data) });
    }
    return out;
  }

  /* ───────────── Rules ───────────── */

  private cls = (id: string) => `wt-rule-${id}`;

  private buildRules(rules: readonly Rule[]) {
    const on = rules.filter((r) => !r.off && this.rules.get(r.id)?.ok);
    const run = (r: Rule) => (this.rules.get(r.id) as { ok: true; expr: CompiledExpr }).expr.run;
    // A rule holds when its condition is TRUE and no earlier stopping rule on the same row holds.
    const holds = (rule: Rule, i: number, column?: string) => {
      const mine = run(rule);
      const stoppers = on
        .slice(0, i)
        .filter((r) => r.stop && r.target !== 'header' && (r.target === 'row' || !column || r.columns?.includes(column)))
        .map(run);
      return stoppers.length ? (row: TData) => mine(row) === true && !stoppers.some((s) => s(row) === true) : (row: TData) => mine(row) === true;
    };
    this.cellRules = new Map();
    this.rowRules = {};
    on.forEach((rule, i) => {
      if (rule.target === 'row') {
        const fn = holds(rule, i);
        this.rowRules[this.cls(rule.id)] = (p) => !!p.data && fn(p.data);
      } else if (rule.target === 'cells') {
        for (const col of rule.columns ?? []) {
          const fn = holds(rule, i, col);
          const map = this.cellRules.get(col) ?? {};
          map[this.cls(rule.id)] = (p) => !!p.data && fn(p.data);
          this.cellRules.set(col, map);
        }
      }
    });
    this.api?.setGridOption('rowClassRules', { ...this.ownRowRules, ...this.rowRules } as never);
    this.headerOn = new Set();
    this.writeSheet();
  }

  /** The class rules a column's cells get from cell rules (an empty object when none). */
  cellRulesFor(colId: string): Record<string, (p: CellClassParams<TData>) => boolean> | undefined {
    this.compile();
    return this.cellRules.get(colId);
  }

  private writeSheet() {
    if (!this.sheet) return;
    const layout = this.layoutOf();
    const root = `.wt-dg-grid[data-wt-rules="${this.scope}"]`;
    const lines: string[] = [];
    // Later rules first, so the first matching rule wins where two set the same property.
    for (const rule of [...(layout.rules ?? [])].reverse()) {
      if (rule.off || !this.rules.get(rule.id)?.ok) continue;
      const body = css(rule.style);
      if (!body) continue;
      if (rule.target === 'cells') lines.push(`${root} .ag-cell.${this.cls(rule.id)} { ${body} }`);
      else if (rule.target === 'row') lines.push(`${root} .ag-row.${this.cls(rule.id)} .ag-cell { ${body} }`);
      else if (this.headerOn.has(rule.id)) {
        for (const col of rule.columns ?? []) lines.push(`${root} .ag-header-cell[col-id="${CSS.escape(col)}"] { ${body} }`);
      }
    }
    this.sheet.textContent = lines.join('\n');
  }

  /** Header rules read only aggregates: evaluate them, and rewrite the sheet when one flips. */
  private headers() {
    const next = new Set<string>();
    for (const rule of this.layoutOf().rules ?? []) {
      const r = this.rules.get(rule.id);
      if (rule.target === 'header' && !rule.off && r?.ok && r.expr.run(null as never) === true) next.add(rule.id);
    }
    if (next.size === this.headerOn.size && [...next].every((id) => this.headerOn.has(id))) return;
    this.headerOn = next;
    this.writeSheet();
  }

  /* ───────────── Calculated columns ───────────── */

  /** The grid's definitions with the layout's calculated columns in them, or the same list. */
  calcDefs(list: Def<TData>[]): Def<TData>[] {
    this.compile();
    const calculated = this.layoutOf().calculated ?? {};
    const present = new Set<string>();
    let changed = false;
    const walk = (defs: Def<TData>[]): Def<TData>[] => {
      const out: Def<TData>[] = [];
      for (const d of defs) {
        if (isGroup(d)) {
          const children = walk(d.children);
          out.push(children === d.children ? d : { ...d, children });
          if (children !== d.children) changed = true;
          continue;
        }
        const id = d.colId ?? d.field;
        if (d.context?.[CALCULATED] && !(id && calculated[id])) {
          changed = true;
          continue;
        }
        if (id && calculated[id]) {
          present.add(id);
          const want = this.calcDef(id, d);
          if (want !== d) changed = true;
          out.push(want);
        } else out.push(d);
      }
      return changed ? out : defs;
    };
    let next = walk(list);
    for (const [id, calc] of Object.entries(calculated)) {
      if (present.has(id)) continue;
      const def = this.calcDef(id);
      const at = calc.after ? next.findIndex((d) => !isGroup(d) && (d.colId ?? d.field) === calc.after) : -1;
      next = at >= 0 ? [...next.slice(0, at + 1), def, ...next.slice(at + 1)] : [...next, def];
      changed = true;
    }
    return changed ? next : list;
  }

  private calcDef(id: string, current?: ColDef<TData>): ColDef<TData> {
    const calc = this.layoutOf().calculated![id]!;
    let getter = this.getters.get(id);
    if (!getter || getter.src !== calc.expression) {
      getter = {
        src: calc.expression,
        fn: (p) => {
          const v = p.data ? this.value(id, p.data) : null;
          return v instanceof ExprError ? v.code : v;
        },
      };
      this.getters.set(id, getter);
    }
    const r = this.calcs.get(id);
    // A label from the layout goes over the name (ColumnSync puts it there): leave it in place.
    const label = this.layoutOf().columns[id]?.header?.label;
    const want: ColDef<TData> = {
      colId: id,
      headerName: label && current?.headerName === label ? label : calc.name,
      valueGetter: getter.fn,
      cellDataType: CELL_DATA_TYPE[r?.ok ? r.expr.type : 'any'],
      context: { ...current?.context, [CALCULATED]: true },
    };
    if (!current) return want;
    const keys = Object.keys(want) as (keyof ColDef<TData>)[];
    const same = keys.every((k) => (k === 'context' ? current.context?.[CALCULATED] === true : current[k] === want[k]));
    return same ? current : { ...current, ...want };
  }

  /* ───────────── Live data ───────────── */

  private id(row: TData): string {
    const getRowId = this.api?.getGridOption('getRowId');
    if (getRowId) return getRowId({ data: row, level: 0, api: this.api!, context: this.api!.getGridOption('context') } as never);
    // Without getRowId, a row is itself: immutable updates then count as remove and add.
    let id = this.ids.get(row as object);
    if (!id) this.ids.set(row as object, (id = `#${++this.nextId}`));
    return id;
  }

  /** Attaches to a grid and its root element; returns the detach function. */
  attach(api: GridApi<TData>, root: HTMLElement, subscribe: (fn: () => void) => () => void): () => void {
    this.api = api;
    this.ownRowRules = (api.getGridOption('rowClassRules') as Record<string, unknown>) ?? {};
    root.dataset.wtRules = this.scope;
    this.sheet = document.createElement('style');
    this.sheet.dataset.wtRules = this.scope;
    document.head.append(this.sheet);
    const engine = (this.engine = new AggregateEngine<TData>({ id: (r) => this.id(r), value: this.value }));
    this.seen.columns = '\u0000';
    const all = () => {
      const rows: TData[] = [];
      api.forEachNode((n) => n.data && rows.push(n.data));
      return rows;
    };
    const visible = () => {
      const rows: TData[] = [];
      api.forEachNodeAfterFilter((n) => n.data && rows.push(n.data));
      return rows;
    };
    const usesVisible = () => this.allExprs().some((e) => e.aggregates.some((k) => k.includes('"VISIBLE"')));
    // The grid sends some events on a timer: one can land after detaching.
    let live = true;
    const reload = () => {
      if (!live) return;
      this.refresh(engine.load(all()));
      if (usesVisible()) this.refresh(engine.loadVisible(visible()));
    };
    const apply = (results: { add?: IRowNode<TData>[]; update?: IRowNode<TData>[]; remove?: IRowNode<TData>[] }[]) => {
      const tx = { add: [] as TData[], update: [] as TData[], remove: [] as TData[] };
      for (const r of results) for (const k of ['add', 'update', 'remove'] as const) for (const n of r[k] ?? []) if (n.data) tx[k].push(n.data);
      this.refresh(engine.apply(tx));
    };

    const onFlushed = (e: { results: unknown[] }) => live && apply(e.results as never);
    const onEdited = (e: { data: TData }) => live && this.refresh(engine.apply({ update: [e.data] }));
    const onFiltered = () => live && usesVisible() && this.refresh(engine.loadVisible(visible()));
    // Whoever compiled first (the column sync, say), repaint once after a recompile.
    const settle = () => {
      if (!live) return;
      this.compile();
      if (!this.stale) return;
      this.stale = false;
      this.refreshAll();
    };
    // Synchronous transactions report their rows only to the caller: hear them on the way back.
    const original = api.applyTransaction.bind(api);
    api.applyTransaction = (tx) => {
      const result = original(tx);
      if (result) apply([result]);
      return result;
    };
    api.addEventListener('rowDataUpdated', reload);
    api.addEventListener('asyncTransactionsFlushed', onFlushed as never);
    api.addEventListener('cellValueChanged', onEdited as never);
    api.addEventListener('modelUpdated', onFiltered);
    api.addEventListener('displayedColumnsChanged', settle);
    const unsubscribe = subscribe(settle);
    reload();
    settle();

    return () => {
      live = false;
      unsubscribe();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      if (this.timer) clearInterval(this.timer);
      this.sheet?.remove();
      this.sheet = null;
      delete root.dataset.wtRules;
      if (!api.isDestroyed()) {
        api.applyTransaction = original;
        api.removeEventListener('rowDataUpdated', reload);
        api.removeEventListener('asyncTransactionsFlushed', onFlushed as never);
        api.removeEventListener('cellValueChanged', onEdited as never);
        api.removeEventListener('modelUpdated', onFiltered);
        api.removeEventListener('displayedColumnsChanged', settle);
      }
      this.api = null;
      this.engine = null;
    };
  }

  /** Refreshes, on the next frame, what reads the changed aggregates. */
  private refresh(keys: Iterable<string>) {
    for (const k of keys) this.pending.add(k);
    if (!this.pending.size || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const keys = this.pending;
      this.pending = new Set();
      this.repaint((e) => (keys.has('*volatile') && e.volatile) || e.aggregates.some((k) => keys.has(k)));
    });
  }

  private refreshAll() {
    this.repaint(() => true);
  }

  private repaint(touches: (e: CompiledExpr) => boolean) {
    const api = this.api;
    if (!api || api.isDestroyed()) return;
    const layout = this.layoutOf();
    const columns = new Set<string>();
    let rows = false;
    for (const [id, c] of this.calcs) if (c.ok && touches(c.expr)) columns.add(id);
    for (const rule of layout.rules ?? []) {
      const r = this.rules.get(rule.id);
      if (!r?.ok || !touches(r.expr)) continue;
      if (rule.target === 'row') rows = true;
      if (rule.target === 'cells') for (const c of rule.columns ?? []) columns.add(c);
    }
    // A calculated column read by another changes it too.
    for (const [id, c] of this.calcs) if (c.ok && c.expr.columns.some((x) => columns.has(x))) columns.add(id);
    const shown = [...columns].filter((c) => api.getColumn(c));
    if (rows) api.redrawRows();
    else if (shown.length) api.refreshCells({ columns: shown, force: true });
    this.headers();
  }
}
