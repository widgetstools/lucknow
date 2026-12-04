import { createPart, iconSetQuartzLight, themeQuartz } from 'ag-grid-community';

import { colors, fonts, fontSize, radius, shadow, type ColorScheme, type SemanticColors } from './tokens';

type QuartzParams = NonNullable<Parameters<typeof themeQuartz.withParams>[0]>;
/** Any parameter accepted by AG Grid's Quartz theme. */
export type AgGridParams = Partial<QuartzParams>;

const px = (value: string) => Number.parseFloat(value);

/** Parameters that are the same in light and dark: type, density and shape. */
export const agGridBaseParams: AgGridParams = {
  fontFamily: fonts.sans,
  fontSize: fontSize.sm,
  headerFontSize: fontSize.sm,
  headerFontWeight: 600,
  spacing: 5,
  borderRadius: px(radius.base),
  wrapperBorderRadius: px(radius.base),
  iconButtonBorderRadius: px(radius.base),
  checkboxBorderRadius: px(radius.base),
  inputBorderRadius: px(radius.base),
  iconSize: 14,
  // Every header cell gets a full-height divider lining up with the column borders below it.
  headerColumnBorderHeight: '100%',
  headerColumnResizeHandleHeight: '100%',
  headerColumnResizeHandleWidth: 1,
};

type Shadows = { sm: string; md: string; lg: string };

/** Maps semantic colors onto AG Grid's color parameters. */
function colorParams(c: SemanticColors, sh: Shadows, scheme: ColorScheme | 'inherit'): AgGridParams {
  return {
    browserColorScheme: scheme,
    backgroundColor: c.grid,
    foregroundColor: c['card-foreground'],
    textColor: c['card-foreground'],
    subtleTextColor: c['muted-foreground'],
    borderColor: c.border,
    accentColor: c.primary,
    // Ticks drawn on an apricot fill use the same dark ink as text on primary.
    checkboxCheckedShapeColor: c['primary-foreground'],
    checkboxIndeterminateShapeColor: c['primary-foreground'],
    invalidColor: c.destructive,

    chromeBackgroundColor: c['grid-chrome'],
    headerBackgroundColor: c['grid-chrome'],
    headerTextColor: c['chrome-foreground'],
    headerCellHoverBackgroundColor: c.accent,
    sideBarBackgroundColor: c['grid-chrome'],
    panelBackgroundColor: c.popover,

    // A spreadsheet grid: row lines and column dividers in the border color, a header set apart by
    // its own background and a stronger rule, a neutral hover, selection tinted with the accent.
    rowBorder: { color: c.border },
    columnBorder: { color: c.border },
    headerColumnBorder: { color: c.border },
    headerColumnResizeHandleColor: c.border,
    headerRowBorder: { color: { ref: 'foregroundColor', mix: 0.28 } },
    pinnedColumnBorder: { color: { ref: 'foregroundColor', mix: 0.28 } },
    rowHoverColor: { ref: 'foregroundColor', mix: 0.045 },
    selectedRowBackgroundColor: { ref: 'accentColor', mix: 0.12 },
    iconColor: c['muted-foreground'],
    rangeSelectionBorderColor: c.ring,
    rangeSelectionBackgroundColor: { ref: 'accentColor', mix: 0.1 },

    inputBackgroundColor: c.grid,
    inputBorder: { color: c.input },
    inputFocusBorder: { color: c.ring },
    focusShadow: { spread: 2, color: { ref: 'accentColor', mix: 0.35 } },

    menuBackgroundColor: c.popover,
    menuTextColor: c['popover-foreground'],
    menuBorder: { color: c.border },
    menuShadow: sh.lg,
    popupShadow: sh.lg,
    dialogShadow: sh.lg,
    cardShadow: sh.md,
    dropdownShadow: sh.md,
    tooltipBackgroundColor: c.popover,
    tooltipTextColor: c['popover-foreground'],
    tooltipBorder: { color: c.border },

    valueChangeDeltaUpColor: c.positive,
    valueChangeDeltaDownColor: c.negative,
    valueChangeValueHighlightBackgroundColor: { ref: 'accentColor', mix: 0.22 },
  };
}

/** Parameter sets for each color scheme, built from the design tokens. */
export const agGridParams: Record<ColorScheme, AgGridParams> = {
  light: colorParams(colors.light, shadow.light, 'light'),
  dark: colorParams(colors.dark, shadow.dark, 'dark'),
};

/**
 * Extra CSS: tabular figures so numbers line up in columns, plus helper classes for
 * trading values (`wt-positive`, `wt-negative`) usable in `cellClass` / `cellClassRules`.
 */
const designSystemPart = createPart({
  feature: 'widgetstoolsDesignSystem',
  css: `
.ag-cell, .ag-header-cell, .ag-status-bar, .ag-paging-panel { font-variant-numeric: tabular-nums; }
.ag-cell.wt-positive { color: var(--ag-value-change-delta-up-color); }
.ag-cell.wt-negative { color: var(--ag-value-change-delta-down-color); }
.ag-cell.wt-mono { font-family: ${fonts.mono}; font-size: 0.95em; }
`,
});

export interface CreateAgGridThemeOptions {
  /** Theme to start from. Default `themeQuartz`. */
  base?: typeof themeQuartz;
  /** Parameters applied in both schemes, after the design system's own. */
  params?: AgGridParams;
  light?: AgGridParams;
  dark?: AgGridParams;
}

/**
 * Builds an AG Grid theme with a `light` and a `dark` mode from the design tokens. Switch mode with
 * `data-ag-theme-mode="dark"` on `<html>` or `<body>` (see `applyColorScheme` and
 * `syncAgGridThemeMode`). Pass overrides to adjust any parameter.
 */
export function createAgGridTheme(options: CreateAgGridThemeOptions = {}) {
  return (options.base ?? themeQuartz)
    .withPart(iconSetQuartzLight)
    .withPart(designSystemPart)
    .withParams({ ...agGridBaseParams, ...options.params })
    .withParams({ ...agGridParams.light, ...options.light }, 'light')
    .withParams({ ...agGridParams.dark, ...options.dark }, 'dark');
}

/** The design system's AG Grid theme, with light and dark modes. */
export const agGridTheme = createAgGridTheme();

const cssVar = Object.fromEntries(
  Object.keys(colors.light).map((k) => [k, `var(--${k})`]),
) as unknown as SemanticColors;

/**
 * Same look, but colors come from the CSS variables in `tokens.css` instead of fixed values. The grid
 * then follows the `dark` class (shadcn's convention, e.g. next-themes) with no AG Grid mode to
 * manage, and picks up any other shadcn theme you load.
 */
export function createAgGridCssVarTheme(options: Omit<CreateAgGridThemeOptions, 'light' | 'dark'> = {}) {
  return (options.base ?? themeQuartz)
    .withPart(iconSetQuartzLight)
    .withPart(designSystemPart)
    .withParams({
      ...agGridBaseParams,
      ...colorParams(cssVar, { sm: 'var(--wt-shadow-sm)', md: 'var(--wt-shadow-md)', lg: 'var(--wt-shadow-lg)' }, 'inherit'),
      fontFamily: 'var(--wt-font-sans)',
      ...options.params,
    });
}

export const agGridCssVarTheme = createAgGridCssVarTheme();
