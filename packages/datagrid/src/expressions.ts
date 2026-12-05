import type { CellClassParams, ColDef, ColGroupDef, GridApi, IRowNode, RowClassParams } from 'ag-grid-community';
import { AggregateEngine, compileExpr, ExprError, type Alert, type CompiledExpr, type ExprColumn, type ExprIssue, type ExprType, type Layout, type RowExplanation, type Rule, type ValueFormat } from '@widgetstools/grid-config';

import { splitMessage, type MessagePart } from './alerts';
import { cellStyleOf } from './format';

type Def<TData> = ColDef<TData> | ColGroupDef<TData>;
const isGroup = <TData>(d: Def<TData>): d is ColGroupDef<TData> => 'children' in d && Array.isArray(d.children);
/** Marks the definitions of calculated columns, so they can be told apart from the app's. */
const CALCULATED = 'wtCalculated';

/** What a calculated column or rule compiled to: something to run, or the mistakes. */
export type Compiled = { ok: true; expr: CompiledExpr } | { ok: false; issues: ExprIssue[] };

/** An alert ready to check: its condition and its message, pieces of text and expressions. */
export interface CompiledAlert {
  alert: Alert;
  when: Compiled;
  message: (MessagePart & { expr?: CompiledExpr | null })[];
}

/** What changed in one batch: the rows added or updated, or everything (new row data). */
export interface Batch<TData> {
  rows: readonly TData[];
  reload: boolean;
  /** The row ids, matching `rows`. */
  ids: readonly string[];
  /** The ids of rows removed in this batch. */
  removed?: readonly string[];
}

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
  private seen = { calculated: undefined as Layout['calculated'], rules: undefined as Layout['rules'], alerts: undefined as Layout['alerts'], columns: '' };
  private alertList: CompiledAlert[] = [];
  private batchListeners = new Set<(b: Batch<TData>) => void>();
  private alertListeners = new Set<() => void>();
  /** Change history of the columns expressions read: each row's last value, the one before, and when it changed. */
  private tracked: string[] = [];
  private trackedAt = new Map<string, number>();
  private last = new Map<string, unknown[]>();
  private before = new Map<string, unknown[]>();
  private changedAt = new Map<string, number[]>();
  private editedRows = new Set<string>();
  private calcs = new Map<string, Compiled>();
  private rules = new Map<string, Compiled>();
  /** Per column: class name → rule predicate, the same objects until the rules change. */
  private cellRules = new Map<string, Record<string, (p: CellClassParams<TData>) => boolean>>();
  private rowRules: Record<string, (p: RowClassParams<TData>) => boolean> = {};
  /** Per column: the cells rules that set a value format, top to bottom. */
  private formatRules = new Map<string, { holds: (row: TData) => boolean; format: ValueFormat }[]>();
  /** Per column: the rows written with a rule's format, and which, to repaint a row whose format changes. */
  private formatSeen = new Map<string, Map<string, ValueFormat>>();
  private ownRowRules: Record<string, unknown> = {};
  private headerOn = new Set<string>();
  /** Value getters per calculated column, made once per expression so definitions keep their identity. */
  private getters = new Map<string, { src: string; fn: ColDef<TData>['valueGetter'] }>();
  private pending = new Set<string>();
  private frame = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private ids = new WeakMap<object, string>();
  private nextId = 0;
  /** Goes up whenever compiled expressions would differ: new columns, rules, calculated columns or aggregates. */
  version = 0;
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

  /** Per column, how to read it from a row: made once per set of grid columns. */
  private readers = new Map<string, (row: TData) => unknown>();

  /** A column's value in a row: a calculated column runs, the rest read their field or getter. */
  value = (colId: string, row: TData): unknown => {
    const calc = this.calcs.get(colId);
    if (calc) return calc.ok ? calc.expr.run(row) : new ExprError('#VALUE!');
    let read = this.readers.get(colId);
    if (!read) {
      read = this.reader(colId);
      if (this.api) this.readers.set(colId, read);
    }
    return read(row);
  };

  private reader(colId: string): (row: TData) => unknown {
    const column = this.api?.getColumn(colId);
    const def = column?.getColDef();
    if (def?.field) {
      const path = def.field.split('.');
      return path.length === 1 ? (row) => (row as Record<string, unknown> | null)?.[path[0]!] : (row) => path.reduce<any>((o, k) => o?.[k], row);
    }
    // A calculated column the layout no longer has, still in the grid for a moment.
    if (def?.context?.[CALCULATED]) return () => new ExprError('#N/A');
    const getter = def?.valueGetter;
    if (typeof getter === 'function') {
      return (row) =>
        getter({
          data: row,
          colDef: def!,
          column: column!,
          api: this.api!,
          context: this.api!.getGridOption('context'),
          node: null,
          getValue: (id: string) => this.value(id, row),
        } as never);
    }
    return (row) => (row as Record<string, unknown> | null)?.[colId];
  }

  private env() {
    return {
      columns: this.columns(),
      value: this.value,
      aggregates: this.engine ?? undefined,
      row: {
        index: (row: TData) => this.node(row)?.rowIndex ?? -1,
        selected: (row: TData) => !!this.node(row)?.isSelected(),
        edited: (row: TData) => this.editedRows.has(this.id(row)),
        previous: (colId: string, row: TData) => this.history(this.before, colId, row),
        updatedAt: (colId: string, row: TData) => this.history(this.changedAt, colId, row) as number | undefined,
      },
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
    const main = layout.calculated !== this.seen.calculated || layout.rules !== this.seen.rules || columnsKey !== this.seen.columns;
    if (!main && layout.alerts === this.seen.alerts) return false;
    if (columnsKey !== this.seen.columns) this.readers.clear();
    this.seen = { calculated: layout.calculated, rules: layout.rules, alerts: layout.alerts, columns: columnsKey };
    this.version++;
    if (main) this.compileMain(layout);
    this.compileAlerts(layout.alerts ?? []);
    this.engine?.retain(this.allExprs().flatMap((e) => e.aggregates));
    this.track();
    this.timer && clearInterval(this.timer);
    this.timer = this.allExprs().some((e) => e.volatile) ? setInterval(() => this.refresh(['*volatile']), 1000) : undefined;
    for (const fn of this.alertListeners) fn();
    return true;
  }

  /** Hears each recompile, so the alert watcher notes where new alerts stand before rows change. */
  onCompile(fn: () => void): () => void {
    this.alertListeners.add(fn);
    return () => this.alertListeners.delete(fn);
  }

  private compileAlerts(alerts: readonly Alert[]) {
    const names = this.columns();
    this.alertList = alerts.map((alert) => {
      const when = this.check(alert.when);
      return {
        alert,
        when: alert.scope === 'book' && when.ok && when.expr.columns.length ? { ok: false, issues: [{ from: 0, to: alert.when.length, message: 'A book alert reads aggregates, not a row: SUM([Notional]) > 50000000' }] } : when,
        message: splitMessage(alert.message, names).map((part) => {
          if (!('src' in part)) return part;
          const r = this.check(part.src);
          return { ...part, expr: r.ok ? r.expr : null };
        }),
      };
    });
  }

  private compileMain(layout: Layout) {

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
    this.stale = true;
  }

  private allExprs(): CompiledExpr[] {
    const alerts = this.alertList.flatMap((a) => [a.when, ...a.message.flatMap((m) => (m.expr ? [{ ok: true as const, expr: m.expr }] : []))]);
    return [...this.calcs.values(), ...this.rules.values(), ...alerts].flatMap((c) => (c.ok ? [c.expr] : []));
  }

  /** The result of a compiled rule, calculated column or alert, or its mistakes, for the studio. */
  status(kind: 'calc' | 'rule' | 'alert', id: string): Compiled | undefined {
    this.compile();
    if (kind === 'alert') return this.alertList.find((a) => a.alert.id === id)?.when;
    return (kind === 'calc' ? this.calcs : this.rules).get(id);
  }

  /** The alerts, compiled, for the alert watcher. */
  alerts(): readonly CompiledAlert[] {
    this.compile();
    return this.alertList;
  }

  /** Hears every batch of changed rows, after aggregates and change history are up to date. */
  onBatch(fn: (b: Batch<TData>) => void): () => void {
    this.batchListeners.add(fn);
    return () => this.batchListeners.delete(fn);
  }

  /** A row's id, as the grid knows it. */
  rowId(row: TData): string {
    return this.id(row);
  }

  /* ───────────── Change history ───────────── */

  private history<T>(map: Map<string, T[]>, colId: string, row: TData): T | undefined {
    const i = this.trackedAt.get(colId);
    return i === undefined ? undefined : map.get(this.id(row))?.[i];
  }

  /** Keeps history for the columns expressions read; starts afresh when that set changes. */
  private track() {
    const next = [...new Set(this.allExprs().flatMap((e) => e.columns))].filter((c) => !this.calcs.has(c)).sort();
    if (next.join('|') === this.tracked.join('|')) return;
    this.tracked = next;
    this.trackedAt = new Map(next.map((c, i) => [c, i]));
    this.before.clear();
    this.changedAt.clear();
    this.last.clear();
    this.api?.forEachNode((n) => n.data && this.last.set(this.id(n.data), next.map((c) => this.value(c, n.data!))));
  }

  /** Notes what changed in these rows since the last batch. */
  private noteChanges(rows: readonly TData[], ids: readonly string[]) {
    if (!this.tracked.length) return;
    const now = Date.now();
    rows.forEach((row, r) => {
      const id = ids[r]!;
      const values = this.tracked.map((c) => this.value(c, row));
      const last = this.last.get(id);
      this.last.set(id, values);
      if (!last) return;
      values.forEach((v, i) => {
        if (Object.is(v, last[i])) return;
        let before = this.before.get(id);
        if (!before) this.before.set(id, (before = []));
        before[i] = last[i];
        let at = this.changedAt.get(id);
        if (!at) this.changedAt.set(id, (at = []));
        at[i] = now;
      });
    });
  }

  private batch(rows: readonly TData[], reload: boolean, removed?: readonly string[]) {
    const ids = rows.map((r) => this.id(r));
    if (reload) {
      this.last.clear();
      this.before.clear();
      this.changedAt.clear();
      this.editedRows.clear();
      rows.forEach((row, i) => this.last.set(ids[i]!, this.tracked.map((c) => this.value(c, row))));
    } else this.noteChanges(rows, ids);
    this.flashRules(rows, ids, reload);
    this.repaintFormats(rows, ids, reload);
    for (const fn of this.batchListeners) fn({ rows, ids, reload, removed });
  }

  /** How many rows a rule matches now, for its live count. */
  matches(ruleId: string): number {
    const r = this.status('rule', ruleId);
    return r?.ok ? this.count(r.expr).matches : 0;
  }

  /** The rules that hold for a row, switched-off ones included (marked), with the values each reads. */
  explain(row: TData): RowExplanation['rules'] {
    const names = new Map(this.columns().map((c) => [c.id, c.name]));
    return (this.layoutOf().rules ?? []).flatMap((rule) => {
      const r = this.rules.get(rule.id);
      if (!r?.ok || rule.target === 'header' || r.expr.run(row) !== true) return [];
      const values = r.expr.columns.map((id): [string, unknown] => [names.get(id) ?? id, this.value(id, row)]);
      return [{ id: rule.id, name: rule.name, target: rule.target, when: rule.when, ...(rule.columns && { columns: [...rule.columns] }), ...(rule.off && { off: true }), values }];
    });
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
    this.formatRules = new Map();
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
          if (rule.format && Object.keys(rule.format).length) {
            const list = this.formatRules.get(col) ?? [];
            list.push({ holds: fn, format: rule.format });
            this.formatRules.set(col, list);
          }
        }
      }
    });
    this.api?.setGridOption('rowClassRules', { ...this.ownRowRules, ...this.rowRules } as never);
    this.headerOn = new Set();
    this.writeSheet();
    // Rows that match a flashing rule now don't flash: only rows that start to match later do.
    this.matched = new Map();
    const rows: TData[] = [];
    this.api?.forEachNode((n) => n.data && rows.push(n.data));
    const ids = rows.map((r) => this.id(r));
    this.flashRules(rows, ids, true);
    this.formatSeen = new Map();
    this.repaintFormats(rows, ids, true);
  }

  /** The value format the first matching rule with one gives a cell, if any. */
  formatFor(colId: string, row: TData): ValueFormat | undefined {
    const list = this.formatRules.get(colId);
    if (list) for (const r of list) if (r.holds(row)) return r.format;
    return undefined;
  }

  /** Whether any rule sets a value format for the column's cells. */
  hasFormatRules(colId: string): boolean {
    this.compile();
    return this.formatRules.has(colId);
  }

  /**
   * Repaints the changed rows whose rule format changed. The grid redraws a cell only when its own
   * value changes, and a rule's condition may read other columns. On a reload, only notes them.
   */
  private repaintFormats(rows: readonly TData[], ids: readonly string[], reload: boolean) {
    const api = this.api;
    if (!api || !this.formatRules.size) return;
    const nodes = new Map<string, IRowNode<TData>>();
    const columns = new Set<string>();
    for (const col of this.formatRules.keys()) {
      let seen = this.formatSeen.get(col);
      if (!seen || reload) this.formatSeen.set(col, (seen = new Map()));
      rows.forEach((row, i) => {
        const id = ids[i]!;
        const format = this.formatFor(col, row);
        if (seen.get(id) === format) return;
        if (format) seen.set(id, format);
        else seen.delete(id);
        const node = !reload && api.getRowNode(id);
        if (!node) return;
        nodes.set(id, node);
        columns.add(col);
      });
    }
    if (nodes.size) api.refreshCells({ rowNodes: [...nodes.values()], columns: [...columns], force: true, suppressFlash: true });
  }

  /** Per flashing rule, the rows it matches, to flash the ones that start to. */
  private matched = new Map<string, Set<string>>();

  private flashRules(rows: readonly TData[], ids: readonly string[], reload: boolean) {
    const api = this.api;
    if (!api) return;
    for (const rule of this.layoutOf().rules ?? []) {
      const r = this.rules.get(rule.id);
      if (!rule.flash || rule.off || rule.target === 'header' || !r?.ok) continue;
      let set = this.matched.get(rule.id);
      if (!set || reload) this.matched.set(rule.id, (set = new Set()));
      const nodes: IRowNode<TData>[] = [];
      rows.forEach((row, i) => {
        const id = ids[i]!;
        if (r.expr.run(row) !== true) return void set.delete(id);
        if (set.has(id)) return;
        set.add(id);
        const node = !reload && api.getRowNode(id);
        if (node) nodes.push(node);
      });
      if (nodes.length) api.flashCells({ rowNodes: nodes, columns: rule.target === 'cells' ? rule.columns : undefined });
    }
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
      // A corner mark: a small triangle in the top right (the row's first cell for row rules).
      const mark = rule.mark ? `background-image: linear-gradient(225deg, ${rule.mark} 0 5px, transparent 5px) !important;` : '';
      if (!body && !mark) continue;
      const cls = this.cls(rule.id);
      const both = [body, mark].filter(Boolean).join(' ');
      if (rule.target === 'cells') lines.push(`${root} .ag-cell.${cls} { ${both} }`);
      else if (rule.target === 'row') {
        if (body) lines.push(`${root} .ag-row.${cls} .ag-cell { ${body} }`);
        if (mark) lines.push(`${root} .ag-row.${cls} .ag-cell[aria-colindex="1"] { ${mark.replace('225deg', '135deg')} }`);
      } else if (this.headerOn.has(rule.id)) {
        for (const col of rule.columns ?? []) lines.push(`${root} .ag-header-cell[col-id="${CSS.escape(col)}"] { ${both} }`);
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
    if (row === null || typeof row !== 'object') return '';
    let id = this.ids.get(row as object);
    if (id !== undefined) return id;
    const getRowId = this.api?.getGridOption('getRowId');
    // Without getRowId, a row is itself: immutable updates then count as remove and add.
    id = getRowId ? getRowId({ data: row, level: 0, api: this.api!, context: this.api!.getGridOption('context') } as never) : `#${++this.nextId}`;
    this.ids.set(row as object, id);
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
      const rows = all();
      this.refresh(engine.load(rows));
      if (usesVisible()) this.refresh(engine.loadVisible(visible()));
      this.batch(rows, true);
    };
    const apply = (results: { add?: IRowNode<TData>[]; update?: IRowNode<TData>[]; remove?: IRowNode<TData>[] }[]) => {
      const tx = { add: [] as TData[], update: [] as TData[], remove: [] as TData[] };
      for (const r of results) for (const k of ['add', 'update', 'remove'] as const) for (const n of r[k] ?? []) if (n.data) tx[k].push(n.data);
      this.refresh(engine.apply(tx));
      const removed = tx.remove.map((row) => this.id(row));
      for (const id of removed) {
        this.last.delete(id);
        this.before.delete(id);
        this.changedAt.delete(id);
      }
      this.batch([...tx.add, ...tx.update], false, removed);
    };

    const onFlushed = (e: { results: unknown[] }) => live && apply(e.results as never);
    const onEdited = (e: { data: TData; source?: string }) => {
      if (!live) return;
      this.refresh(engine.apply({ update: [e.data] }));
      if (e.source === 'edit') this.editedRows.add(this.id(e.data));
      this.batch([e.data], false);
    };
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
    // The grid sends rowDataUpdated for transactions too, before their own events: only new row data reloads.
    let rowData = api.getGridOption('rowData');
    const onRowData = () => {
      // Clearing the rows is part of destroying the grid, when its options can no longer be read.
      if (api.isDestroyed()) return;
      const next = api.getGridOption('rowData');
      if (next === rowData) return;
      rowData = next;
      reload();
    };
    api.addEventListener('rowDataUpdated', onRowData);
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
        api.removeEventListener('rowDataUpdated', onRowData);
        api.removeEventListener('asyncTransactionsFlushed', onFlushed as never);
        api.removeEventListener('cellValueChanged', onEdited as never);
        api.removeEventListener('modelUpdated', onFiltered);
        api.removeEventListener('displayedColumnsChanged', settle);
      }
      this.api = null;
      this.readers.clear();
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
