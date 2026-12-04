import type {
  CellClassParams,
  ColDef,
  Column,
  ColGroupDef,
  GridApi,
  HeaderClassParams,
  ICellRendererComp,
  ICellRendererParams,
} from 'ag-grid-community';

import {
  HEADER_PARTS,
  type CellPart,
  type CellSettings,
  type ColumnFormat,
  type ColumnLayout,
  type HeaderIcon,
  type HeaderPart,
  type HeaderSettings,
  type Layout,
} from '@widgetstools/grid-config';

import {
  cellClassesOf,
  cellStyleOf,
  headerClassesOf,
  headerStyleOf,
  numberFormatter,
  writesNumbers,
  type FormatStore,
  type InlineStyle,
} from './format';
import type { Batch, ExpressionRuntime } from './expressions';
import { excelClass } from './excel';
import type { EditingDefs } from './editing';
import { TypedFloatingFilter, typedFilterKind } from './typedFilter';
import { groupDefs, same } from './groups';

/** Lucide paths (24×24, stroked) for the header icons a layout may name. */
const ICON_PATHS: Record<HeaderIcon, string> = {
  dollar: '<path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  percent: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  hash: '<path d="M4 9h16"/><path d="M4 15h16"/><path d="M10 3 8 21"/><path d="M16 3l-2 18"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2 2 9.3l6.9-1z"/>',
  alert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  trendUp: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  trendDown: '<path d="m22 17-8.5-8.5-5 5L2 7"/><path d="M16 17h6v-6"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
};

export function headerIconSvg(name: HeaderIcon): string {
  return `<svg class="wt-dg-hdr-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

/**
 * An AG Grid header template for the settings, or `undefined` when the default header will do.
 * The parts appear in the listed order, left to right; a part left out is not shown.
 */
export function headerTemplate(settings: HeaderSettings | undefined): string | undefined {
  if (!settings?.icon && !settings?.parts) return undefined;
  const icon = settings.icon ? headerIconSvg(settings.icon.name) : '';
  const part: Record<HeaderPart, string> = {
    label:
      '<div data-ref="eLabel" class="ag-header-cell-label" role="presentation">' +
      (settings.icon?.position === 'before' ? icon : '') +
      '<span data-ref="eText" class="ag-header-cell-text"></span>' +
      (settings.icon?.position === 'after' ? icon : '') +
      '<span data-ref="eFilter" class="ag-header-icon ag-header-label-icon ag-filter-icon" aria-hidden="true"></span>' +
      '</div>',
    sort: '<ag-sort-indicator data-ref="eSortIndicator"></ag-sort-indicator>',
    filter: '<span data-ref="eFilterButton" class="ag-header-icon ag-header-cell-filter-button" aria-hidden="true"></span>',
    menu: '<span data-ref="eMenu" class="ag-header-icon ag-header-cell-menu-button" aria-hidden="true"></span>',
  };
  const parts = settings.parts ?? HEADER_PARTS;
  return `<div class="ag-cell-label-container wt-dg-hdr" role="presentation">${parts.map((p) => part[p]).join('')}</div>`;
}

const SPARK_POINTS = 30;

/**
 * Largest absolute value per column, for data bars and heat, worked out when a cell first needs it.
 * With the expression runtime it is then kept from each batch: a bigger value raises it, and only
 * the row holding it moving down (or going) costs a fresh look at every row. Without the runtime it
 * is worked out again after each change to the rows.
 */
class ColumnMax {
  private readonly cache = new Map<string, { max: number; at: string | null }>();
  private listening = false;

  constructor(private readonly x?: ExpressionRuntime) {
    x?.onBatch((b) => this.note(b));
  }

  get(api: GridApi, colId: string): number {
    if (!this.x && !this.listening) {
      this.listening = true;
      for (const e of ['modelUpdated', 'cellValueChanged', 'rowDataUpdated'] as const) api.addEventListener(e, () => this.cache.clear());
    }
    let hit = this.cache.get(colId);
    // The grid draws changed cells before the batch reaches us: check the row holding the largest still does.
    if (hit?.at != null) {
      const node = api.getRowNode(hit.at);
      const v = node && api.getCellValue({ rowNode: node, colKey: colId });
      if (typeof v !== 'number' || Math.abs(v) !== hit.max) hit = undefined;
    }
    if (!hit) {
      hit = { max: 0, at: null };
      const found = hit;
      api.forEachNode((node) => {
        const v = api.getCellValue({ rowNode: node, colKey: colId });
        if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) > found.max) (found.max = Math.abs(v)), (found.at = node.id ?? null);
      });
      this.cache.set(colId, hit);
    }
    return hit.max;
  }

  private note(b: Batch<unknown>) {
    if (b.reload) return this.cache.clear();
    const x = this.x!;
    for (const [colId, hit] of this.cache) {
      if (hit.at != null && b.removed?.includes(hit.at)) {
        this.cache.delete(colId);
        continue;
      }
      for (let i = 0; i < b.rows.length; i++) {
        const v = x.value(colId, b.rows[i]);
        const size = typeof v === 'number' && Number.isFinite(v) ? Math.abs(v) : 0;
        if (size >= hit.max) (hit.max = size), (hit.at = b.ids[i]!);
        else if (b.ids[i] === hit.at) {
          this.cache.delete(colId);
          break;
        }
      }
    }
  }
}

type CellsSource = (colId: string) => CellSettings | undefined;
type HistorySource = (colId: string, row: unknown) => readonly number[] | undefined;

const SVG = 'http://www.w3.org/2000/svg';

/** A small line of a cell's recent values, colored by the last move. */
function sparkline(values: readonly number[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 48 14');
  svg.setAttribute('aria-hidden', 'true');
  if (values.length > 1) {
    const lo = Math.min(...values);
    const span = Math.max(...values) - lo || 1;
    const line = document.createElementNS(SVG, 'polyline');
    line.setAttribute('points', values.map((v, i) => `${((i / (values.length - 1)) * 47 + 0.5).toFixed(1)},${(13 - ((v - lo) / span) * 12).toFixed(1)}`).join(' '));
    svg.append(line);
    svg.dataset.sign = String(Math.sign(values.at(-1)! - values.at(-2)!));
  }
  return svg;
}

/**
 * A cell built from parts, in the column's order: change arrow, value (or a pill colored by value),
 * data bar, badge (the size of the last change), a heat tint by the value's size, and a sparkline
 * of recent values. Reads its settings when it renders, so a change needs only a cell refresh.
 */
function makePartsRenderer(cellsOf: CellsSource, historyOf: HistorySource, maxOf: ColumnMax) {
  return class CellParts implements ICellRendererComp {
    private gui = document.createElement('span');
    private parts: readonly CellPart[] = [];
    private last: unknown;
    private delta = 0;

    init(params: ICellRendererParams) {
      this.gui.className = 'wt-dg-parts';
      this.render(params);
    }

    getGui() {
      return this.gui;
    }

    refresh(params: ICellRendererParams): boolean {
      const parts = cellsOf(params.column?.getColId() ?? '')?.parts ?? ['value'];
      if (parts.join() !== this.parts.join()) return false;
      this.render(params);
      return true;
    }

    private render(params: ICellRendererParams) {
      const colId = params.column?.getColId() ?? '';
      const cells = cellsOf(colId);
      this.parts = cells?.parts ?? ['value'];
      const value = params.value;
      if (typeof value === 'number' && typeof this.last === 'number' && value !== this.last) this.delta = value - this.last;
      this.last = value;
      const text = params.valueFormatted ?? (value == null ? '' : String(value));
      const els = this.parts.map((part) => {
        const el = document.createElement('span');
        el.className = `wt-dg-part wt-dg-part-${part}`;
        if (part === 'value') {
          el.textContent = text;
        } else if (part === 'pill') {
          el.textContent = text;
          const color = value == null ? undefined : cells?.pills?.[String(value)];
          if (color) el.style.setProperty('--wt-dg-pill', color);
        } else if (part === 'heat') {
          const max = typeof value === 'number' ? maxOf.get(params.api, colId) : 0;
          el.style.setProperty('--wt-dg-heat', String(max ? Math.min(1, Math.abs(value as number) / max) : 0));
          el.dataset.sign = String(Math.sign(Number(value) || 0));
        } else if (part === 'spark') {
          // The grid draws a changed cell before the batch is recorded: add the value it shows.
          const points = historyOf(colId, params.data) ?? [];
          el.append(sparkline(typeof value === 'number' && points.at(-1) !== value ? [...points, value] : points));
        } else if (part === 'change') {
          el.textContent = this.delta > 0 ? '▲' : this.delta < 0 ? '▼' : '';
          el.dataset.sign = String(Math.sign(this.delta));
        } else if (part === 'badge') {
          if (this.delta) el.textContent = `${this.delta > 0 ? '+' : '−'}${Math.abs(+this.delta.toPrecision(4))}`;
          el.dataset.sign = String(Math.sign(this.delta));
        } else if (part === 'bar') {
          const of = cells?.barOf && params.node ? params.api.getCellValue({ rowNode: params.node, colKey: cells.barOf }) : undefined;
          const max = typeof value !== 'number' ? 0 : cells?.barOf ? (typeof of === 'number' ? Math.abs(of) : 0) : maxOf.get(params.api, colId);
          const fill = document.createElement('span');
          fill.style.width = `${max ? Math.min(100, Math.round((Math.abs(value as number) / max) * 100)) : 0}%`;
          el.dataset.sign = String(Math.sign(Number(value) || 0));
          el.append(fill);
        }
        return el;
      });
      this.gui.replaceChildren(...els);
    }
  };
}

/** The column definition keys the layout manages; everything else is the column's own. */
const KEYS = [
  'headerName',
  'headerTooltip',
  'headerComponentParams',
  'headerStyle',
  'headerClass',
  'cellRenderer',
  'enableCellChangeFlash',
  'cellStyle',
  'cellClassRules',
  'valueFormatter',
  'editable',
  'cellEditor',
  'cellEditorParams',
  'floatingFilterComponent',
] as const;
type Key = (typeof KEYS)[number];
type Patch = Partial<Pick<ColDef, Key>>;

type StyleSource = ColDef['cellStyle'] | ColDef['headerStyle'];

/** Our values win; blank ones clear what we set before without hiding the column's own. */
function mergeStyle(own: object | null | undefined, ours: InlineStyle): InlineStyle {
  const out: InlineStyle = {};
  for (const [k, v] of Object.entries(ours)) if (v === '') out[k] = '';
  Object.assign(out, own ?? {});
  for (const [k, v] of Object.entries(ours)) if (v !== '') out[k] = v;
  return out;
}

const classList = (c: unknown): string[] => (Array.isArray(c) ? c : typeof c === 'string' ? c.split(/\s+/).filter(Boolean) : []);

/**
 * Builds each column's definition from the layout: header label, tooltip and template, header and
 * cell styles and classes, number formatter and composed cell renderer. The grid gets them through
 * grid options only: `columnDefs` when it is created, `setGridOption('columnDefs', …)` after.
 *
 * Remembers each column's own values, so clearing a setting puts them back. Comparisons are by
 * value, so the copies `getColumnDefs()` hands back count as unchanged: a definition is replaced
 * only when the layout asks for something different.
 */
export class ColumnSync {
  private readonly originals = new Map<string, Patch>();
  private readonly applied = new Map<string, Patch>();
  /** Columns whose styles we have set, so clearing them writes blanks (the grid never removes a style). */
  private readonly styled = new Set<string>();
  private readonly headerStyled = new Set<string>();
  /** Callbacks per column, made once per own value so they keep their identity across updates. */
  private readonly callbacks = new Map<string, { own: unknown; fn: unknown }>();
  private readonly renderer: ReturnType<typeof makePartsRenderer>;

  constructor(
    private readonly columnOf: (colId: string) => ColumnLayout | undefined,
    private readonly store?: FormatStore,
    private readonly groupsOf?: () => Layout['groups'],
    private readonly expressions?: ExpressionRuntime,
    private readonly editing?: EditingDefs,
  ) {
    this.renderer = makePartsRenderer(
      (id) => columnOf(id)?.cells,
      (id, row) => (expressions && row ? this.history.get(id)?.get(expressions.rowId(row)) : undefined),
      new ColumnMax(expressions),
    );
    expressions?.onBatch((b) => this.record(b.rows, b.reload));
  }

  /** Recent values per sparkline column and row, at most {@link SPARK_POINTS}, from every batch. */
  private readonly history = new Map<string, Map<string, number[]>>();

  private record(rows: readonly unknown[], reload: boolean) {
    const x = this.expressions!;
    for (const colId of this.sparkColumns()) {
      let byRow = this.history.get(colId);
      if (!byRow || reload) this.history.set(colId, (byRow = new Map()));
      for (const row of rows) {
        const v = x.value(colId, row);
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        const id = x.rowId(row);
        const points = byRow.get(id);
        if (!points) byRow.set(id, [v]);
        else if (points.at(-1) !== v) {
          points.push(v);
          if (points.length > SPARK_POINTS) points.shift();
        }
      }
    }
    for (const colId of this.history.keys()) if (!this.sparkColumns().includes(colId)) this.history.delete(colId);
  }

  private sparkColumns(): string[] {
    return (this.store?.layout.layout ? Object.entries(this.store.layout.layout.columns) : []).filter(([, c]) => c.cells?.parts?.includes('spark')).map(([id]) => id);
  }

  /** Per column, the direction of each row's last change, for the up and down flash colors. */
  private tickRules(id: string): Record<string, (p: CellClassParams) => boolean> {
    return this.callback(`tk:${id}`, null, () => {
      const last = new Map<string, { v: unknown; dir: number }>();
      const dir = (p: CellClassParams) => {
        const key = p.node.id ?? '';
        const seen = last.get(key);
        if (!seen) last.set(key, { v: p.value, dir: 0 });
        else if (!Object.is(seen.v, p.value)) {
          seen.dir = typeof p.value === 'number' && typeof seen.v === 'number' ? Math.sign(p.value - seen.v) : 0;
          seen.v = p.value;
        }
        return last.get(key)!.dir;
      };
      return { 'wt-dg-up': (p: CellClassParams) => dir(p) > 0, 'wt-dg-down': (p: CellClassParams) => dir(p) < 0 };
    });
  }

  /** The column's own header name, before any label from the layout. */
  ownName(colId: string): string | undefined {
    const own = this.originals.get(colId);
    return own && 'headerName' in own ? own.headerName : undefined;
  }

  /** Whether the layout gives the column a label of its own. */
  hasLabel(colId: string): boolean {
    return !!this.columnOf(colId)?.header?.label;
  }

  private callback<T>(key: string, own: unknown, make: () => T): T {
    const hit = this.callbacks.get(key);
    if (hit && hit.own === own) return hit.fn as T;
    const fn = make();
    this.callbacks.set(key, { own, fn });
    return fn;
  }

  private format(id: string): ColumnFormat | undefined {
    return this.store ? this.store.get(id) : this.columnOf(id)?.format;
  }

  /** What the layout wants for a column, given the column's own definition. */
  private wanted(id: string, own: Patch, def: ColDef): Patch {
    const column = this.columnOf(id);
    const f = this.format(id);
    const h = f?.header;
    const want: Patch = {};
    const settings = column?.header;
    if (settings?.label) want.headerName = settings.label;
    if (settings?.tooltip) want.headerTooltip = settings.tooltip;
    const template = headerTemplate(settings);
    if (template) want.headerComponentParams = { ...own.headerComponentParams, template };
    if (column?.cells?.parts) want.cellRenderer = this.renderer;
    if (column?.cells?.flash) want.enableCellChangeFlash = true;
    const ticks = column?.cells?.flash === 'tick' ? this.tickRules(id) : undefined;

    if (this.store && (writesNumbers(f) || this.expressions?.hasFormatRules(id))) {
      const store = this.store;
      const x = this.expressions;
      want.valueFormatter = this.callback(`vf:${id}`, own.valueFormatter, () => numberFormatter(store, own.valueFormatter, x && ((col, row) => x.formatFor(col, row))));
    }

    // Cell styles. Sign colors depend on the value, and so does a column's own style callback.
    if (f) this.styled.add(id);
    if (this.styled.has(id)) {
      const ownStyle = own.cellStyle as StyleSource;
      if (f?.signColors || f?.code || typeof ownStyle === 'function') {
        want.cellStyle = this.callback(`cs:${id}`, ownStyle, () => (p: CellClassParams) => {
          const base = typeof ownStyle === 'function' ? ownStyle(p as never) : ownStyle;
          return mergeStyle(base, cellStyleOf(this.format(id), p.value));
        });
      } else {
        want.cellStyle = mergeStyle(ownStyle as object | undefined, cellStyleOf(f, undefined));
      }
    }
    // A class rule, not cellClass: the grid removes a rule's class when the rule turns false.
    const rules = this.expressions?.cellRulesFor(id);
    if (this.styled.has(id) || rules || ticks) {
      want.cellClassRules = {
        ...own.cellClassRules,
        ...(this.styled.has(id) && { 'wt-dg-bordered': this.callback(`cr:${id}`, null, () => () => cellClassesOf(this.format(id)).includes('wt-dg-bordered')) }),
        // For Excel export: the column's style in the file finds its cells by this class.
        ...(this.styled.has(id) && { [excelClass(id)]: this.callback(`xc:${id}`, null, () => () => !!this.format(id)) }),
        ...ticks,
        ...rules,
      };
    }

    if (h) this.headerStyled.add(id);
    if (this.headerStyled.has(id)) {
      const ownStyle = own.headerStyle as StyleSource;
      want.headerStyle =
        typeof ownStyle === 'function'
          ? this.callback(`hs:${id}`, ownStyle, () => (p: HeaderClassParams) => mergeStyle(ownStyle(p as never), headerStyleOf(this.format(id)?.header)))
          : mergeStyle(ownStyle, headerStyleOf(h));
    }
    const headerClasses = headerClassesOf(h);
    if (headerClasses.length) want.headerClass = withHeaderClasses(own.headerClass, headerClasses, (make) => this.callback(`hc:${id}`, own.headerClass, make));
    if (this.editing) Object.assign(want, this.editing.patch(id, column?.editing, own, def));
    // Number and date columns read typed filters (>100, Q1 2025) in the filter row.
    if (own.floatingFilterComponent === undefined && typedFilterKind(def)) want.floatingFilterComponent = TypedFloatingFilter;
    return want;
  }

  /** Returns the definition to use, or the same object when nothing changes. */
  def<T extends ColDef>(def: T): T {
    const id = def.colId ?? def.field;
    if (!id) return def;
    const applied = this.applied.get(id) ?? {};
    const originals = this.originals.get(id) ?? {};
    // A value we did not set is the column's own (new column definitions from the app, say).
    const own: Patch = {};
    for (const k of KEYS) {
      const current = def[k];
      own[k] = k in applied && same(current, applied[k]) ? originals[k] : current;
    }
    const want = this.wanted(id, own, def);
    const next: Patch = {};
    let changed = false;
    for (const k of KEYS) {
      const value = k in want ? want[k] : own[k];
      if (!same(value, def[k])) changed = true;
      next[k] = value;
    }
    this.applied.set(id, want);
    this.originals.set(id, own);
    if (!changed) return def;
    const out = { ...def } as T;
    for (const k of KEYS) {
      if (next[k] === undefined) delete out[k];
      else (out as Patch)[k] = next[k] as never;
    }
    return out;
  }

  /** The grid's definitions as the layout wants them: its calculated columns and groups, then each column's settings. */
  layoutDefs<TData>(list: (ColDef<TData> | ColGroupDef<TData>)[]): (ColDef<TData> | ColGroupDef<TData>)[] {
    const all = this.expressions ? this.expressions.calcDefs(list) : list;
    return this.defs(this.groupsOf ? groupDefs(all, this.groupsOf()) : all);
  }

  /** Every definition in a list (groups included), or the same list when nothing changes. */
  defs<TData>(list: (ColDef<TData> | ColGroupDef<TData>)[]): (ColDef<TData> | ColGroupDef<TData>)[] {
    let changed = false;
    const next = list.map((d): ColDef<TData> | ColGroupDef<TData> => {
      let out: ColDef<TData> | ColGroupDef<TData>;
      if ('children' in d && Array.isArray(d.children)) {
        const children = this.defs(d.children);
        out = children === d.children ? d : { ...d, children };
      } else {
        out = this.def(d as ColDef<TData>);
      }
      if (out !== d) changed = true;
      return out;
    });
    return changed ? next : list;
  }
}

type HeaderClassFn = (p: HeaderClassParams) => string[];

/** The column's own header classes plus ours, as a list, or a callback when the column's own is one. */
function withHeaderClasses(
  own: ColDef['headerClass'],
  ours: string[],
  cached: (make: () => HeaderClassFn) => HeaderClassFn,
): ColDef['headerClass'] {
  if (typeof own === 'function') return cached(() => (p: HeaderClassParams) => [...classList(own(p)), ...ours]);
  return [...classList(own), ...ours];
}


/**
 * More replacements than this in a second, each one answering the grid's own `newColumnsLoaded`,
 * means the definitions never settle: an update loop.
 */
export const MAX_COLUMN_UPDATES_PER_SECOND = 10;

/**
 * Keeps the grid's column definitions in step with the layout, through grid options only. A layout
 * change replaces the definitions once (when they differ), then refreshes just the changed columns'
 * cells and the header. Column definitions the app sets later get the layout's settings back.
 *
 * Guarded against update loops. The replacement it makes never starts another round. And a loop can
 * only run through `newColumnsLoaded`, so replacements made in answer to it are counted: more than
 * {@link MAX_COLUMN_UPDATES_PER_SECOND} in a second stop those, with an error. Layout changes (people
 * editing columns, however fast) are never counted or held back.
 */
export function bindColumns<TData>(api: GridApi<TData>, store: FormatStore, sync: ColumnSync): () => void {
  let syncing = false;
  let tripped = false;
  let recent: number[] = [];

  /** Replaces the definitions when the layout wants something else. Returns whether it did. */
  const apply = (): boolean => {
    if (syncing || api.isDestroyed()) return false;
    const defs = api.getColumnDefs();
    if (!defs) return false;
    const next = sync.layoutDefs(defs);
    if (next === defs) return false;
    syncing = true;
    try {
      api.setGridOption('columnDefs', next);
    } finally {
      syncing = false;
    }
    // Group headers take their label and style from the new definitions.
    api.refreshHeader();
    return true;
  };

  const onNewColumns = () => {
    if (tripped || syncing) return;
    if (!apply()) return;
    const now = performance.now();
    recent = recent.filter((t) => now - t < 1000);
    recent.push(now);
    if (recent.length >= MAX_COLUMN_UPDATES_PER_SECOND) {
      tripped = true;
      console.error(
        `[datagrid] Column definitions did not settle: replaced ${MAX_COLUMN_UPDATES_PER_SECOND} times in a second after ` +
          'the grid loaded new columns. Stopped re-applying layout settings to new columns; layout changes still apply.',
      );
    }
  };

  const unsubscribe = store.subscribe((change) => {
    if (api.isDestroyed()) return;
    apply();
    // Styles and formats are read as cells and headers render: repaint only what changed.
    const columns = change.columns.filter((id) => api.getColumn(id));
    if (!columns.length) return;
    api.refreshCells({ columns, force: true });
    api.refreshHeader();
  });
  api.addEventListener('newColumnsLoaded', onNewColumns);

  return () => {
    unsubscribe();
    if (!api.isDestroyed()) api.removeEventListener('newColumnsLoaded', onNewColumns);
  };
}

/** AG Grid's name for a column with no `headerName`: its field in words ("orderId" → "Order Id"). */
function humanize(field: string): string {
  return field
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z])([a-z])/g, '$1 $2$3')
    .replace(/\./g, ' ')
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** The column's own name, as the grid would show it without a label from the layout. */
export function ownColumnName(sync: ColumnSync, column: Column): string {
  const id = column.getColId();
  const def = column.getColDef();
  return sync.ownName(id) ?? (sync.hasLabel(id) ? humanize(def.field ?? id) : (def.headerName ?? humanize(def.field ?? id)));
}
