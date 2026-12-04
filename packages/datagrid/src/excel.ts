import type { ExcelExportParams, ExcelStyle, GridApi, ProcessCellForExportParams } from 'ag-grid-community';
import { excelFormat, formatValue, toDate, type ColumnFormat, type TextFormat } from '@widgetstools/grid-config';

import type { ExpressionRuntime } from './expressions';
import { writesNumbers, type FormatStore } from './format';

/** The class a formatted column's cells carry, so its Excel style finds them. */
export const excelClass = (colId: string) => `wt-xf-${colId.replace(/[^\w-]/g, '_')}`;

const OURS = /^wt-(xf|rule)-/;
const ALIGN = { left: 'Left', center: 'Center', right: 'Right' } as const;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** A local date and time as Excel's DateTime cells take it. */
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;

/**
 * Excel export with the layout's look: every export (the toolbar's, the palette's or the app's own
 * `exportDataAsExcel` call) gets each column's number format as an Excel code, its text style, and
 * cells rules' fills and text. The grid reads `excelStyles` at each export, so ours are rewritten in
 * place just before it. What Excel can't write (bond ticks, a rule's number format) goes as the text
 * the grid shows. Row rules stay on screen only.
 */
export class ExcelFormats<TData> {
  /** Give the grid this array as `excelStyles` (the app's own), so it has one to rewrite. */
  readonly styles: ExcelStyle[];

  constructor(
    own: ExcelStyle[] | undefined,
    private readonly store: FormatStore,
    private readonly runtime: ExpressionRuntime<TData>,
  ) {
    this.styles = [...(own ?? [])];
  }

  attach(api: GridApi<TData>, root: HTMLElement): () => void {
    const exportFile = api.exportDataAsExcel.bind(api);
    const getData = api.getDataAsExcel.bind(api);
    api.exportDataAsExcel = (params) => exportFile(this.prepare(api, root, params));
    api.getDataAsExcel = (params) => getData(this.prepare(api, root, params));
    return () => {
      api.exportDataAsExcel = exportFile;
      api.getDataAsExcel = getData;
    };
  }

  /** Writes our Excel styles for the layout as it is now, and the params that write values to match. */
  prepare(api: GridApi<TData>, root: HTMLElement, params?: ExcelExportParams): ExcelExportParams {
    const colors = new ColorReader(root);
    const mine: ExcelStyle[] = [];
    for (const column of api.getColumns() ?? []) {
      const id = column.getColId();
      const f = this.store.get(id);
      if (!f) continue;
      const x = writesNumbers(f) ? excelFormat(f) : undefined;
      mine.push({
        id: excelClass(id),
        ...excelText(f, colors),
        ...(x && { numberFormat: { format: x.code } }),
        ...(x?.date && { dataType: 'DateTime' as const }),
      });
    }
    // Later styles win where two set the same thing, and the first matching rule wins on screen.
    for (const rule of [...(this.store.layout.layout.rules ?? [])].reverse()) {
      if (!rule.off && rule.target === 'cells') mine.push({ id: `wt-rule-${rule.id}`, ...excelText(rule.style, colors) });
    }
    colors.done();
    // The grid keeps its own copy of the array it was given: rewrite that one, in place.
    const held = (api.getGridOption('excelStyles') as ExcelStyle[] | undefined) ?? this.styles;
    held.splice(0, held.length, ...held.filter((s) => !OURS.test(s.id)), ...mine);
    const own = params?.processCellCallback;
    return { ...params, processCellCallback: own ?? ((p) => this.cell(p) as string) };
  }

  /** A cell's value for the file: a number Excel formats itself, a date, or the text the grid shows. */
  private cell(p: ProcessCellForExportParams<TData>): unknown {
    const id = p.column.getColId();
    const data = p.node?.data;
    const base = this.store.get(id);
    const rule = data ? this.runtime.formatFor(id, data) : undefined;
    const f: ColumnFormat | undefined = rule ? { ...base, ...rule } : base;
    if (!f || !writesNumbers(f)) {
      // As the grid exports by default: through the column's own formatter, if it has one.
      const def = p.column.getColDef();
      return def.valueFormatter && def.useValueFormatterForExport !== false ? p.formatValue(p.value) : p.value;
    }
    const x = rule ? undefined : excelFormat(f);
    if (x?.date) {
      const d = toDate(p.value);
      return d ? isoLocal(d) : p.value;
    }
    if (x && typeof p.value === 'number') return p.value * (x.factor ?? 1);
    return formatValue(p.value, f) ?? p.formatValue(p.value);
  }
}

function excelText(f: TextFormat | undefined, colors: ColorReader): Omit<ExcelStyle, 'id'> {
  if (!f) return {};
  const font: NonNullable<ExcelStyle['font']> = {};
  if (f.bold || f.weight === 600) font.bold = true;
  if (f.italic) font.italic = true;
  if (f.underline) font.underline = 'Single';
  if (f.fontSize) font.size = Math.round(f.fontSize * 0.75 * 2) / 2;
  const color = f.color && colors.hex(f.color);
  if (color) font.color = color;
  const fill = f.background && colors.hex(f.background);
  return {
    ...(Object.keys(font).length && { font }),
    ...(fill && { interior: { color: fill, pattern: 'Solid' as const } }),
    ...(f.align && { alignment: { horizontal: ALIGN[f.align] } }),
  };
}

/**
 * Turns any CSS color the layout uses (`var(--positive)`, `color-mix(…)`) into the hex Excel
 * takes, as the grid shows it, with any transparency laid over white.
 */
class ColorReader {
  private readonly probe = document.createElement('span');
  private readonly cache = new Map<string, string | undefined>();
  private ctx: CanvasRenderingContext2D | null | undefined;

  constructor(root: HTMLElement) {
    this.probe.style.display = 'none';
    root.append(this.probe);
  }

  hex(css: string): string | undefined {
    if (this.cache.has(css)) return this.cache.get(css);
    this.probe.style.color = '';
    this.probe.style.color = css;
    const computed = getComputedStyle(this.probe).color;
    let rgba = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(computed)?.slice(1).map(Number);
    if (!rgba && computed) {
      // Other color spaces (oklab from color-mix, say): let a canvas turn them into sRGB.
      if (this.ctx === undefined) this.ctx = /jsdom/.test(navigator.userAgent) ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (this.ctx) {
        this.ctx.clearRect(0, 0, 1, 1);
        this.ctx.fillStyle = computed;
        this.ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = this.ctx.getImageData(0, 0, 1, 1).data;
        rgba = [r!, g!, b!, a! / 255];
      }
    }
    let out: string | undefined;
    if (rgba) {
      const a = Number.isFinite(rgba[3]) ? rgba[3]! : 1;
      out = `#${rgba
        .slice(0, 3)
        .map((c) =>
          Math.round(c * a + 255 * (1 - a))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`.toUpperCase();
    }
    this.cache.set(css, out);
    return out;
  }

  done() {
    this.probe.remove();
  }
}
