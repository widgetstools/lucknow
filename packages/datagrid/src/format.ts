import type {
  CellClassRules,
  ColDef,
  ColGroupDef,
  GridApi,
  ValueFormatterFunc,
  ValueFormatterParams,
} from 'ag-grid-community';

import {
  DEFAULT_FONT_SIZE,
  LayoutController,
  MAX_DECIMALS,
  formatNumber,
  formatTick32,
  type CellAlign,
  type CellBorder,
  type CellSide,
  type ColumnFormat,
  type FormatPatch,
  type LayoutChange,
  type NumberStyle,
  type Op,
  type TextFormat,
  type TextPatch,
} from '@widgetstools/grid-config';

import { ColumnSync } from './columns';

export { DEFAULT_FONT_SIZE, MAX_DECIMALS, formatNumber, formatTick32 };
export type { CellAlign, CellBorder, CellSide, ColumnFormat, NumberStyle, TextFormat };

type Ids = string | readonly string[];
const list = (ids: Ids): string[] => (typeof ids === 'string' ? [ids] : [...ids]);

/** A toolbar-style patch (`undefined` means "remove") as an operation patch (`null` means "remove"). */
function toPatch<T extends object>(patch: T): { [K in keyof T]: T[K] | null } {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) out[k] = v === undefined ? null : v;
  return out as { [K in keyof T]: T[K] | null };
}

/**
 * The grid's column formats, read from its layout. Every change is an operation on the layout
 * controller (`.layout`), so it can be undone, explained and saved; the helpers below each make
 * one operation, so a change to many columns is one undo step. A plain object outside React: the
 * grid reads it directly when it renders cells.
 */
export class FormatStore {
  readonly layout: LayoutController;

  constructor(layout: LayoutController = new LayoutController()) {
    this.layout = layout;
  }

  get(colId: string | null | undefined): ColumnFormat | undefined {
    return colId ? this.layout.layout.columns[colId]?.format : undefined;
  }

  *entries(): IterableIterator<[string, ColumnFormat]> {
    for (const [id, column] of Object.entries(this.layout.layout.columns)) {
      if (column.format) yield [id, column.format];
    }
  }

  /** Applies operations as one undo step; see `LayoutController.apply`. */
  apply(ops: Op | readonly Op[], label?: string): LayoutChange | undefined {
    return this.layout.apply(ops, label);
  }

  /** Merges `patch` into the columns' cell formats. Keys set to `undefined` or `false` are removed. */
  update(ids: Ids, patch: Omit<Partial<ColumnFormat>, 'header'>): void {
    this.layout.apply({ op: 'format.update', columns: list(ids), patch: toPatch(patch) as FormatPatch });
  }

  /** Merges `patch` into the columns' header formats. */
  updateHeader(ids: Ids, patch: Partial<TextFormat>): void {
    this.layout.apply({ op: 'format.updateHeader', columns: list(ids), patch: toPatch(patch) as TextPatch });
  }

  /** Replaces the columns' formats entirely (templates, the format painter). */
  set(ids: Ids, format: ColumnFormat | undefined): void {
    this.layout.apply({ op: 'format.set', columns: list(ids), format: format ?? null });
  }

  clear(ids: Ids): void {
    this.set(ids, undefined);
  }

  clearHeader(ids: Ids): void {
    this.layout.apply({ op: 'format.clearHeader', columns: list(ids) });
  }

  /** Removes every column's format. */
  clearAll(): void {
    this.layout.apply({ op: 'format.clearAll' });
  }

  /** Increases on every change; usable as a snapshot for `useSyncExternalStore`. */
  getVersion = (): number => this.layout.version;

  /** Listens for changes; the change says which columns differ. */
  subscribe = (listener: (change: LayoutChange) => void): (() => void) => this.layout.subscribe(listener);
}

/** True when the format changes how a column's numbers are written. */
export const writesNumbers = (f: ColumnFormat | undefined) =>
  !!f &&
  (f.numberStyle != null || f.decimals != null || !!f.thousands || !!f.scale || !!f.negative || !!f.prefix || !!f.suffix);

/** True when the format changes how a column's numbers are written or colored. */
export const hasNumberFormat = (f: ColumnFormat | undefined) => writesNumbers(f) || !!f?.signColors;

/** Escapes a value for use inside a double-quoted CSS attribute selector. */
const attr = (value: string) => value.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ');

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const BORDER_COLOR = 'color-mix(in oklab, currentColor 45%, transparent)';
const FAMILY = { sans: 'var(--wt-font-sans, inherit)', mono: 'var(--wt-font-mono, ui-monospace, monospace)' };

/** The sides a border setting covers. */
export function borderSides(border: CellBorder | undefined): readonly CellSide[] {
  if (!border) return [];
  if (border === 'all') return SIDES;
  return typeof border === 'string' ? [border] : border;
}

function textDecls(f: TextFormat): string[] {
  const decls: string[] = [];
  const weight = f.bold ? 700 : f.weight;
  if (weight) decls.push(`font-weight: ${weight}`);
  if (f.italic) decls.push('font-style: italic');
  if (f.underline) decls.push('text-decoration: underline');
  if (f.fontSize) decls.push(`font-size: ${f.fontSize}px`);
  if (f.fontFamily) decls.push(`font-family: ${FAMILY[f.fontFamily]}`);
  if (f.textCase) decls.push(`text-transform: ${f.textCase === 'upper' ? 'uppercase' : f.textCase === 'lower' ? 'lowercase' : 'capitalize'}`);
  if (f.color) decls.push(`color: ${f.color}`);
  if (f.background) decls.push(`background-color: ${f.background}`);
  return decls;
}

/**
 * Borders drawn on a pseudo-element laid over the cell, so dashed and dotted lines work and the
 * grid's own focus and range borders on the cell stay untouched.
 */
function borderRule(selector: string, f: TextFormat): string | null {
  const sides = borderSides(f.border);
  if (!sides.length) return null;
  const line = `${f.borderWidth ?? 1}px ${f.borderStyle ?? 'solid'} ${f.borderColor ?? BORDER_COLOR}`;
  const decls = ["content: ''", 'position: absolute', 'inset: 0', 'pointer-events: none', ...sides.map((s) => `border-${s}: ${line}`)];
  return `${selector} { ${decls.join('; ')} }`;
}

/**
 * The CSS for the store's text styles, one set of rules per formatted column, scoped to the element
 * carrying `data-wt-grid="<scope>"`. Styling through CSS means a format change costs the grid
 * nothing: no column definitions are replaced and no cells re-render.
 */
export function formatCss(store: FormatStore, scope: string): string {
  const rules: string[] = [];
  const root = `[data-wt-grid="${attr(scope)}"]`;
  for (const [colId, f] of store.entries()) {
    const cell = `${root} .ag-cell[col-id="${attr(colId)}"]`;
    const decls = textDecls(f);
    if (f.align) {
      // Cells lay out their content with flexbox, so align that too.
      const justify = f.align === 'left' ? 'flex-start' : f.align === 'right' ? 'flex-end' : 'center';
      decls.push(`text-align: ${f.align}`, `justify-content: ${justify}`);
    }
    if (decls.length) rules.push(`${cell} { ${decls.join('; ')} }`);
    const cellBorder = borderRule(`${cell}::after`, f);
    if (cellBorder) rules.push(cellBorder);
    if (f.signColors) {
      // More specific than the column's own color, so the sign wins.
      rules.push(`${cell}.wt-fmt-pos { color: var(--positive, #16a34a) }`);
      rules.push(`${cell}.wt-fmt-neg { color: var(--negative, #dc2626) }`);
    }

    const h = f.header;
    if (h) {
      const header = `${root} .ag-header-cell[col-id="${attr(colId)}"]`;
      const hDecls = textDecls(h);
      if (hDecls.length) rules.push(`${header} { ${hDecls.join('; ')} }`);
      // AG Grid draws the column separator with the header's ::after, so borders use ::before.
      const headerBorder = borderRule(`${header}::before`, h);
      if (headerBorder) rules.push(headerBorder);
      if (h.bold || h.weight || h.italic || h.underline) {
        // The label carries AG Grid's own weight; restate ours on it.
        const label = textDecls({ bold: h.bold, weight: h.weight, italic: h.italic, underline: h.underline });
        rules.push(`${header} .ag-header-cell-text { ${label.join('; ')} }`);
      }
      if (h.align) {
        // Numeric headers reverse their label; set the direction explicitly so all three work.
        const dir = h.align === 'right' ? 'row-reverse' : 'row';
        const justify = h.align === 'center' ? 'center' : 'flex-start';
        rules.push(`${header} .ag-header-cell-label { flex-direction: ${dir}; justify-content: ${justify} }`);
        // A header template from the layout lists its parts in visual order.
        const end = h.align === 'right' ? 'flex-end' : h.align === 'center' ? 'center' : 'flex-start';
        rules.push(`${header} .wt-dg-hdr .ag-header-cell-label { flex-direction: row; justify-content: ${end} }`);
      }
    }
  }
  return rules.join('\n');
}

const WRAPPED = Symbol('wtFormat');
type Marked<T> = T & { [WRAPPED]?: FormatStore };

/**
 * A value formatter that applies the store's number format for its column, read when each cell
 * renders, and otherwise defers to the column's own formatter. Changing the format later then
 * needs only a cell refresh.
 */
function numberFormatter<TData>(store: FormatStore, original: ColDef<TData>['valueFormatter']): Marked<ValueFormatterFunc<TData>> {
  const fn: Marked<ValueFormatterFunc<TData>> = (params: ValueFormatterParams<TData>) => {
    const f = store.get(params.column?.getColId());
    if (writesNumbers(f) && typeof params.value === 'number') {
      return formatNumber(params.value, f!);
    }
    if (typeof original === 'function') {
      return original(params);
    }
    return params.value == null ? '' : String(params.value);
  };
  fn[WRAPPED] = store;
  return fn;
}

/** Adds the sign classes (`wt-fmt-pos`, `wt-fmt-neg`) to the column's own cell class rules. */
function signRules<TData>(store: FormatStore, original: ColDef<TData>['cellClassRules']): CellClassRules<TData> {
  const signOf = (p: { value: unknown; colDef: ColDef<TData>; column?: { getColId(): string } | null }) => {
    const id = p.column?.getColId() ?? p.colDef.colId ?? p.colDef.field;
    return store.get(id as string)?.signColors && typeof p.value === 'number' ? Math.sign(p.value) : 0;
  };
  const pos: Marked<(p: unknown) => boolean> = (p) => signOf(p as never) > 0;
  // Marked on the rule, not the object: the grid hands back a copy of `cellClassRules` from
  // getColumnDefs(), without symbol keys, but the same functions.
  pos[WRAPPED] = store;
  return { ...original, 'wt-fmt-pos': pos, 'wt-fmt-neg': (p) => signOf(p as never) < 0 };
}

/**
 * Makes sure every column with a number format has the store's value formatter and sign classes,
 * and, given a `ColumnSync`, the layout's header and cell settings, using only the grid API
 * (`getColumnDefs` / `setGridOption`). Columns keep their current width,
 * order, sort and visibility. Does nothing, and returns `false`, when every such column has them.
 */
export function syncNumberFormatters<TData>(api: GridApi<TData>, store: FormatStore, columns?: ColumnSync): boolean {
  const defs = api.getColumnDefs();
  if (!defs) return false;
  let changed = false;
  const visit = (list: (ColDef<TData> | ColGroupDef<TData>)[]): (ColDef<TData> | ColGroupDef<TData>)[] =>
    list.map((def) => {
      if ('children' in def && Array.isArray(def.children)) {
        return { ...def, children: visit(def.children) };
      }
      const own = def as ColDef<TData>;
      const col = columns ? columns.def(own) : own;
      if (col !== own) changed = true;
      if (!hasNumberFormat(store.get(col.colId ?? col.field))) return col;
      const formatter = col.valueFormatter as Marked<ValueFormatterFunc<TData>> | undefined;
      const pos = col.cellClassRules?.['wt-fmt-pos'] as Marked<object> | undefined;
      const needsFormatter = formatter?.[WRAPPED] !== store;
      const needsRules = pos?.[WRAPPED] !== store;
      if (!needsFormatter && !needsRules) return col;
      changed = true;
      return {
        ...col,
        valueFormatter: needsFormatter ? numberFormatter(store, col.valueFormatter) : col.valueFormatter,
        cellClassRules: needsRules ? signRules(store, col.cellClassRules) : col.cellClassRules,
      };
    });
  const next = visit(defs);
  if (changed) api.setGridOption('columnDefs', next);
  return changed;
}

/**
 * Connects a format store to a grid. Text styles go into a `<style>` element scoped to `scope`;
 * number formats go through the grid API and refresh only the changed columns' cells. Returns a
 * function that disconnects and removes the styles.
 */
export function bindFormats<TData>(
  api: GridApi<TData>,
  store: FormatStore,
  scope: string,
  sync = new ColumnSync((id) => store.layout.layout.columns[id]),
): () => void {
  const style = document.createElement('style');
  style.dataset.wtGridFormats = scope;
  document.head.appendChild(style);
  const writeCss = () => {
    style.textContent = formatCss(store, scope);
  };
  writeCss();
  syncNumberFormatters(api, store, sync);

  // The guard keeps the update it makes from starting another round, should a check ever miss.
  let syncing = false;
  const resync = () => {
    if (syncing) return;
    syncing = true;
    try {
      syncNumberFormatters(api, store, sync);
    } finally {
      syncing = false;
    }
  };

  const unsubscribe = store.subscribe((change) => {
    writeCss();
    if (api.isDestroyed()) return;
    resync();
    // Number formats and sign classes are read as cells render; repaint only the changed columns.
    const columns = change.columns.filter((id) => api.getColumn(id));
    if (columns.length) api.refreshCells({ columns, force: true });
  });

  // Columns replaced through the API (setGridOption('columnDefs', …)) get their formatters back.
  // Idempotent: the update it may make finds every formatter in place and stops there.
  api.addEventListener('newColumnsLoaded', resync);

  return () => {
    unsubscribe();
    style.remove();
    if (!api.isDestroyed()) api.removeEventListener('newColumnsLoaded', resync);
  };
}

/** Column id the grid will use for this definition, when it can be known in advance. */
export function colIdOf(def: ColDef): string | undefined {
  return def.colId ?? def.field ?? undefined;
}
