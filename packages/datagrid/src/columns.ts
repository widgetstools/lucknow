import type { ColDef, GridApi, ICellRendererComp, ICellRendererParams } from 'ag-grid-community';

import { HEADER_PARTS, type CellPart, type ColumnLayout, type HeaderIcon, type HeaderPart, type HeaderSettings } from '@widgetstools/grid-config';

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

/** Largest absolute value per column, worked out when a data bar first needs it. */
const barMax = new WeakMap<GridApi, Map<string, number>>();

function columnMax(api: GridApi, colId: string): number {
  let cache = barMax.get(api);
  if (!cache) {
    const fresh = new Map<string, number>();
    cache = fresh;
    barMax.set(api, fresh);
    const reset = () => fresh.clear();
    for (const e of ['modelUpdated', 'cellValueChanged', 'rowDataUpdated'] as const) api.addEventListener(e, reset);
  }
  let max = cache.get(colId);
  if (max == null) {
    max = 0;
    api.forEachNode((node) => {
      const v = api.getCellValue({ rowNode: node, colKey: colId });
      if (typeof v === 'number' && Number.isFinite(v)) max = Math.max(max!, Math.abs(v));
    });
    cache.set(colId, max);
  }
  return max;
}

type PartsSource = (colId: string) => readonly CellPart[] | undefined;

/**
 * A cell built from parts: change arrow, value, data bar and badge (the size of the last change),
 * in the column's order. Reads the parts when it renders, so a new order needs only a cell refresh.
 */
function makePartsRenderer(partsOf: PartsSource) {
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
      const parts = partsOf(params.column?.getColId() ?? '') ?? ['value'];
      if (parts.join() !== this.parts.join()) return false;
      this.render(params);
      return true;
    }

    private render(params: ICellRendererParams) {
      const colId = params.column?.getColId() ?? '';
      this.parts = partsOf(colId) ?? ['value'];
      const value = params.value;
      if (typeof value === 'number' && typeof this.last === 'number' && value !== this.last) this.delta = value - this.last;
      this.last = value;
      const text = params.valueFormatted ?? (value == null ? '' : String(value));
      const els = this.parts.map((part) => {
        const el = document.createElement('span');
        el.className = `wt-dg-part wt-dg-part-${part}`;
        if (part === 'value') {
          el.textContent = text;
        } else if (part === 'change') {
          el.textContent = this.delta > 0 ? '▲' : this.delta < 0 ? '▼' : '';
          el.dataset.sign = String(Math.sign(this.delta));
        } else if (part === 'badge') {
          if (this.delta) el.textContent = `${this.delta > 0 ? '+' : '−'}${Math.abs(+this.delta.toPrecision(4))}`;
          el.dataset.sign = String(Math.sign(this.delta));
        } else if (part === 'bar') {
          const max = typeof value === 'number' ? columnMax(params.api, colId) : 0;
          const fill = document.createElement('span');
          fill.style.width = `${max ? Math.round((Math.abs(value as number) / max) * 100) : 0}%`;
          el.dataset.sign = String(Math.sign(Number(value) || 0));
          el.append(fill);
        }
        return el;
      });
      this.gui.replaceChildren(...els);
    }
  };
}

const KEYS = ['headerName', 'headerTooltip', 'headerComponentParams', 'cellRenderer'] as const;
type Key = (typeof KEYS)[number];
type Patch = Partial<Pick<ColDef, Key>>;

/**
 * Keeps column definitions in step with the layout's header and cell settings: header label,
 * tooltip and template, and the composed cell renderer. Remembers each column's own values, so
 * clearing a setting puts them back.
 */
export class ColumnSync {
  private readonly originals = new Map<string, Patch>();
  private readonly applied = new Map<string, Patch>();
  private readonly renderer: ReturnType<typeof makePartsRenderer>;

  constructor(private readonly columnOf: (colId: string) => ColumnLayout | undefined) {
    this.renderer = makePartsRenderer((id) => columnOf(id)?.cells?.parts);
  }

  /** The column's own header name, before any label from the layout. */
  ownName(colId: string): string | undefined {
    const own = this.originals.get(colId);
    return own && 'headerName' in own ? own.headerName : undefined;
  }

  /** What the layout wants for a column, given the column's own definition. */
  private wanted(id: string, own: Patch): Patch {
    const column = this.columnOf(id);
    const want: Patch = {};
    const h = column?.header;
    if (h?.label) want.headerName = h.label;
    if (h?.tooltip) want.headerTooltip = h.tooltip;
    const template = headerTemplate(h);
    if (template) want.headerComponentParams = { ...own.headerComponentParams, template };
    if (column?.cells?.parts) want.cellRenderer = this.renderer;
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
    const want = this.wanted(id, own);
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
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}
