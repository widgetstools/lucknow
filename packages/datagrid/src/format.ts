import type { ColDef, ValueFormatterFunc, ValueFormatterParams } from 'ag-grid-community';

import {
  DEFAULT_FONT_SIZE,
  LayoutController,
  MAX_DECIMALS,
  formatNumber,
  formatCode,
  formatValue,
  resolveFormat,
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
  type ValueFormat,
  type TextPatch,
} from '@widgetstools/grid-config';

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

  /** A column's format as it shows: its templates, then its own format. */
  get(colId: string | null | undefined): ColumnFormat | undefined {
    return colId ? resolveFormat(this.layout.layout, colId) : undefined;
  }

  *entries(): IterableIterator<[string, ColumnFormat]> {
    for (const id of Object.keys(this.layout.layout.columns)) {
      const format = this.get(id);
      if (format) yield [id, format];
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
  (f.numberStyle != null || !!f.code || f.decimals != null || !!f.thousands || !!f.scale || !!f.negative || !!f.prefix || !!f.suffix);

/** True when the format changes how a column's numbers are written or colored. */
export const hasNumberFormat = (f: ColumnFormat | undefined) => writesNumbers(f) || !!f?.signColors;

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const BORDER_COLOR = 'color-mix(in oklab, currentColor 45%, transparent)';
const FAMILY = { sans: 'var(--wt-font-sans, inherit)', mono: 'var(--wt-font-mono, ui-monospace, monospace)' };
const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

/** The sides a border setting covers. */
export function borderSides(border: CellBorder | undefined): readonly CellSide[] {
  if (!border) return [];
  if (border === 'all') return SIDES;
  return typeof border === 'string' ? [border] : border;
}

/** Inline styles: every key the layout may set, so a key left out is cleared (the grid never removes one). */
export type InlineStyle = Record<string, string>;

const BLANK_TEXT: InlineStyle = {
  fontWeight: '',
  fontStyle: '',
  textDecoration: '',
  fontSize: '',
  fontFamily: '',
  textTransform: '',
  color: '',
  backgroundColor: '',
  '--wt-bt': '',
  '--wt-br': '',
  '--wt-bb': '',
  '--wt-bl': '',
};

function textStyle(f: TextFormat | undefined): InlineStyle {
  const s = { ...BLANK_TEXT };
  if (!f) return s;
  const weight = f.bold ? 700 : f.weight;
  if (weight) s.fontWeight = String(weight);
  if (f.italic) s.fontStyle = 'italic';
  if (f.underline) s.textDecoration = 'underline';
  if (f.fontSize) s.fontSize = `${f.fontSize}px`;
  if (f.fontFamily) s.fontFamily = FAMILY[f.fontFamily];
  if (f.textCase) s.textTransform = f.textCase === 'upper' ? 'uppercase' : f.textCase === 'lower' ? 'lowercase' : 'capitalize';
  if (f.color) s.color = f.color;
  if (f.background) s.backgroundColor = f.background;
  // Borders are drawn by a pseudo-element (see styles.css), from these per-side values.
  const line = `${f.borderWidth ?? 1}px ${f.borderStyle ?? 'solid'} ${f.borderColor ?? BORDER_COLOR}`;
  for (const side of borderSides(f.border)) s[`--wt-b${side[0]}`] = line;
  return s;
}

/**
 * A cell's inline style for its column format and value: text, fill, alignment, borders and sign
 * colors. Returned from the column's `cellStyle` callback, so a format change needs only a cell
 * refresh through the grid API.
 */
export function cellStyleOf(f: ColumnFormat | undefined, value: unknown): InlineStyle {
  const s: InlineStyle = { ...textStyle(f), textAlign: '', justifyContent: '' };
  if (f?.align) {
    // Cells lay out their content with flexbox, so align that too.
    s.textAlign = f.align;
    s.justifyContent = JUSTIFY[f.align];
  }
  if (f?.signColors && typeof value === 'number' && value !== 0) {
    s.color = value > 0 ? 'var(--positive, #16a34a)' : 'var(--negative, #dc2626)';
  }
  // A format code's section may color the value: [Red] for negatives, say.
  const coded = f?.code ? formatCode(value, f.code).color : undefined;
  if (coded) s.color = coded;
  return s;
}

/** The classes a cell needs for its column format: the border layer, when there is a border. */
export function cellClassesOf(f: ColumnFormat | undefined): string[] {
  return borderSides(f?.border).length ? ['wt-dg-bordered'] : [];
}

/** A header's inline style for its column's header format. */
export function headerStyleOf(h: TextFormat | undefined): InlineStyle {
  const s: InlineStyle = { ...textStyle(h), '--wt-h-weight': '' };
  const weight = h?.bold ? 700 : h?.weight;
  // The label carries AG Grid's own weight, so styles.css restates ours on it.
  if (weight) s['--wt-h-weight'] = String(weight);
  return s;
}

/** The classes a header needs: label weight, italic, underline and alignment, and the border layer. */
export function headerClassesOf(h: TextFormat | undefined): string[] {
  if (!h) return [];
  const out: string[] = [];
  if (h.bold || h.weight) out.push('wt-dg-h-weight');
  if (h.italic) out.push('wt-dg-h-italic');
  if (h.underline) out.push('wt-dg-h-underline');
  if (h.align) out.push(`wt-dg-h-${h.align}`);
  if (borderSides(h.border).length) out.push('wt-dg-bordered');
  return out;
}

/**
 * A value formatter that applies the store's number format for its column, read when each cell
 * renders, and otherwise defers to the column's own formatter. Changing the format later then
 * needs only a cell refresh.
 */
export function numberFormatter<TData>(
  store: FormatStore,
  original: ColDef<TData>['valueFormatter'],
  ruleFormat?: (colId: string, row: TData) => ValueFormat | undefined,
): ValueFormatterFunc<TData> {
  return (params: ValueFormatterParams<TData>) => {
    const id = params.column?.getColId();
    const base = store.get(id);
    // A matching rule's format goes over the column's own, key by key.
    const rule = id && params.data ? ruleFormat?.(id, params.data) : undefined;
    const f = rule ? { ...base, ...rule } : base;
    const text = writesNumbers(f) ? formatValue(params.value, f!) : undefined;
    if (text !== undefined) return text;
    if (typeof original === 'function') {
      return original(params);
    }
    return params.value == null ? '' : String(params.value);
  };
}
