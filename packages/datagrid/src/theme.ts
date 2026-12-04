import type { ThemeColor, ThemeSettings } from '@widgetstools/grid-config';

/** The CSS variables each layout color sets: AG Grid's theme parameters, and ours for up and down. */
const VARS: Record<ThemeColor, (c: string) => string> = {
  tickUp: (c) => `--wt-dg-up: ${c};`,
  tickDown: (c) => `--wt-dg-down: ${c};`,
  flash: (c) => `--ag-value-change-value-highlight-background-color: ${c};`,
  rowHover: (c) => `--ag-row-hover-color: ${c};`,
  selection: (c) => `--ag-selected-row-background-color: ${c};`,
  rangeFill: (c) => `--ag-range-selection-background-color: ${c};`,
  rangeBorder: (c) => `--ag-range-selection-border-color: ${c};`,
  zebra: (c) => `--ag-odd-row-background-color: ${c};`,
  pinnedRow: (c) => `--ag-pinned-row-background-color: ${c};`,
  header: (c) => `--ag-header-background-color: ${c};`,
  gridLines: (c) => `--ag-border-color: ${c}; --ag-row-border: solid 1px ${c}; --ag-column-border: solid 1px ${c}; --ag-header-column-border: solid 1px ${c};`,
  columnHover: (c) => `--ag-column-hover-color: ${c};`,
};

/** Row and header heights per density, set as grid options so they win over an app's own heights. */
export const DENSITY_HEIGHTS = {
  compact: { rowHeight: 24, headerHeight: 28 },
  comfortable: { rowHeight: 36, headerHeight: 40 },
} as const;

/**
 * Font sizes per density. Heights are not set here: the grid measures the theme's heights once and
 * keeps them, so a height set in CSS would outlive the density that set it.
 */
const DENSITY = {
  compact: '--ag-font-size: 11px; --ag-header-font-size: 11px;',
  comfortable: '--ag-font-size: 13px; --ag-header-font-size: 13px;',
};

let nextScope = 0;

/**
 * A layout's theme for one grid: one stylesheet, scoped to the grid's root, that sets AG Grid's
 * theme variables on the element that declares them (so they win over the theme's own values).
 * Dark values apply when the grid is dark: its own `dark` scheme, or the page's `dark` class.
 */
export class ThemeSheet {
  private readonly scope = `t${++nextScope}`;
  private sheet: HTMLStyleElement | null = null;
  private last = '';

  attach(root: HTMLElement): () => void {
    root.dataset.wtTheme = this.scope;
    this.sheet = document.createElement('style');
    this.sheet.dataset.wtTheme = this.scope;
    document.head.append(this.sheet);
    this.sheet.textContent = this.last;
    return () => {
      this.sheet?.remove();
      this.sheet = null;
      delete root.dataset.wtTheme;
    };
  }

  /** Writes the theme; returns whether anything changed. */
  update(theme: ThemeSettings | undefined): boolean {
    const root = `.wt-datagrid[data-wt-theme="${this.scope}"]`;
    const target = (sel: string) => `${sel} [class*="ag-theme-params-"]`;
    const light: string[] = [];
    const dark: string[] = [];
    for (const [name, pair] of Object.entries(theme?.colors ?? {})) {
      const write = VARS[name as ThemeColor];
      if (!write || !pair) continue;
      if (pair.light) light.push(write(pair.light));
      if (pair.dark) dark.push(write(pair.dark));
    }
    const lines: string[] = [];
    const base = [theme?.density ? DENSITY[theme.density] : '', ...light].filter(Boolean).join(' ');
    if (base) lines.push(`${target(root)} { ${base} }`);
    if (dark.length) lines.push(`${target(`:is(html.dark ${root}:not(.light), ${root}.dark)`)} { ${dark.join(' ')} }`);
    const text = lines.join('\n');
    if (text === this.last) return false;
    this.last = text;
    if (this.sheet) this.sheet.textContent = text;
    return true;
  }
}
