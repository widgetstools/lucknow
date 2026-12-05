/**
 * Widgetstools design tokens: the single source of truth for every color, font and radius.
 *
 * Colors are OKLCH strings (the format shadcn/ui and Tailwind v4 use). The CSS files in `css/` and
 * the AG Grid themes are generated from these values, so change them here and run `npm run css`.
 */

export type ColorScheme = 'light' | 'dark';

/** Raw color ramps. Prefer the semantic tokens below in components. */
export const palette = {
  /** Charcoal: near-neutral greys with a faint cool cast, for surfaces, lines and text. */
  neutral: {
    0: 'oklch(1 0 0)',
    25: 'oklch(0.99 0.001 255)',
    50: 'oklch(0.978 0.002 255)',
    100: 'oklch(0.958 0.003 255)',
    200: 'oklch(0.918 0.005 255)',
    300: 'oklch(0.86 0.007 255)',
    400: 'oklch(0.7 0.012 255)',
    500: 'oklch(0.56 0.013 255)',
    600: 'oklch(0.45 0.013 255)',
    700: 'oklch(0.37 0.013 255)',
    750: 'oklch(0.315 0.013 255)',
    800: 'oklch(0.278 0.012 255)',
    850: 'oklch(0.248 0.011 255)',
    900: 'oklch(0.218 0.01 255)',
    925: 'oklch(0.19 0.009 255)',
    950: 'oklch(0.165 0.008 255)',
    975: 'oklch(0.142 0.007 255)',
  },
  /** Apricot: a soft peach, the brand and primary action color. Dark text sits on it. */
  apricot: {
    50: 'oklch(0.98 0.014 66)',
    100: 'oklch(0.958 0.03 64)',
    200: 'oklch(0.928 0.05 62)',
    300: 'oklch(0.9 0.068 60)',
    400: 'oklch(0.868 0.085 58)',
    500: 'oklch(0.83 0.098 56)',
    600: 'oklch(0.74 0.122 58)',
    700: 'oklch(0.62 0.12 54)',
    800: 'oklch(0.51 0.1 50)',
  },
  /** Gains, buys, fills, success: an exchange green. */
  green: {
    100: 'oklch(0.95 0.05 160)',
    300: 'oklch(0.86 0.13 160)',
    400: 'oklch(0.75 0.17 160)',
    500: 'oklch(0.7 0.17 160)',
    600: 'oklch(0.6 0.15 160)',
    700: 'oklch(0.5 0.12 160)',
  },
  /** Losses, sells, rejects, destructive actions: an exchange red. */
  red: {
    100: 'oklch(0.94 0.04 15)',
    300: 'oklch(0.81 0.11 15)',
    400: 'oklch(0.67 0.21 15)',
    500: 'oklch(0.64 0.22 17)',
    600: 'oklch(0.58 0.22 20)',
    700: 'oklch(0.5 0.19 22)',
  },
  /** Warnings and pending states: a yellow kept clear of apricot. */
  yellow: {
    400: 'oklch(0.88 0.15 95)',
    500: 'oklch(0.84 0.16 90)',
    600: 'oklch(0.74 0.15 85)',
  },
  /** Information and the first chart series. */
  azure: {
    400: 'oklch(0.74 0.13 245)',
    500: 'oklch(0.66 0.16 250)',
    600: 'oklch(0.57 0.17 255)',
  },
  violet: {
    400: 'oklch(0.72 0.15 300)',
    500: 'oklch(0.63 0.2 298)',
  },
  teal: {
    400: 'oklch(0.8 0.12 190)',
    500: 'oklch(0.72 0.12 192)',
  },
} as const;

/**
 * Semantic color tokens. The first group has exactly the names shadcn/ui expects; the second group
 * adds status and trading colors. Each becomes a CSS variable (`--background`, `--positive`, …) and
 * a Tailwind color (`bg-background`, `text-positive`, …).
 */
export interface SemanticColors {
  background: string;
  foreground: string;
  card: string;
  'card-foreground': string;
  popover: string;
  'popover-foreground': string;
  primary: string;
  'primary-foreground': string;
  secondary: string;
  'secondary-foreground': string;
  muted: string;
  'muted-foreground': string;
  accent: string;
  'accent-foreground': string;
  destructive: string;
  'destructive-foreground': string;
  border: string;
  input: string;
  ring: string;
  'chart-1': string;
  'chart-2': string;
  'chart-3': string;
  'chart-4': string;
  'chart-5': string;
  sidebar: string;
  'sidebar-foreground': string;
  'sidebar-primary': string;
  'sidebar-primary-foreground': string;
  'sidebar-accent': string;
  'sidebar-accent-foreground': string;
  'sidebar-border': string;
  'sidebar-ring': string;

  /**
   * Apricot for text and icons on normal surfaces and on apricot tints (pressed buttons, links,
   * eyebrows). `primary` itself is a fill color: on white it is too light to read as text.
   */
  'primary-text': string;
  /** Header rows, toolbars and other "chrome" around data. */
  chrome: string;
  'chrome-foreground': string;
  /** Data grid body. In dark mode a lifted panel tone, so dense tables stay easy to read. */
  grid: string;
  /** Grid header rows and side bar. */
  'grid-chrome': string;
  /** The datagrid's toolbars. In dark mode a step darker than the header, so the two read apart. */
  'grid-toolbar': string;
  success: string;
  'success-foreground': string;
  warning: string;
  'warning-foreground': string;
  info: string;
  'info-foreground': string;
  /** Price up, P&L gain, buy side. */
  positive: string;
  /** Price down, P&L loss, sell side. */
  negative: string;
  /** Subtle background behind positive / negative values (flashes, badges). */
  'positive-muted': string;
  'negative-muted': string;
}

const n = palette.neutral;
const ap = palette.apricot;
const g = palette.green;
const r = palette.red;
const y = palette.yellow;
const az = palette.azure;

export const colors: Record<ColorScheme, SemanticColors> = {
  light: {
    background: n[50],
    foreground: n[950],
    card: n[0],
    'card-foreground': n[950],
    popover: n[0],
    'popover-foreground': n[950],
    primary: ap[600],
    'primary-foreground': n[975],
    secondary: n[100],
    'secondary-foreground': n[900],
    muted: n[100],
    // 600, not 500: muted text needs 4.5:1 on the light greys it sits on (WCAG AA).
    'muted-foreground': n[600],
    accent: n[100],
    'accent-foreground': n[900],
    destructive: r[600],
    'destructive-foreground': n[25],
    border: n[200],
    input: n[200],
    ring: ap[700],
    'chart-1': ap[700],
    'chart-2': az[500],
    'chart-3': palette.teal[500],
    'chart-4': palette.violet[500],
    'chart-5': r[400],
    sidebar: n[25],
    'sidebar-foreground': n[950],
    'sidebar-primary': ap[600],
    'sidebar-primary-foreground': n[975],
    'sidebar-accent': n[100],
    'sidebar-accent-foreground': n[900],
    'sidebar-border': n[200],
    'sidebar-ring': ap[700],

    'primary-text': ap[800],
    chrome: n[25],
    'chrome-foreground': n[500],
    grid: n[0],
    'grid-chrome': n[100],
    'grid-toolbar': n[100],
    success: g[600],
    'success-foreground': n[25],
    warning: y[500],
    'warning-foreground': n[975],
    info: az[600],
    'info-foreground': n[25],
    // 700: green text needs 4.5:1 on white; 600 has 3.6:1.
    positive: g[700],
    negative: r[600],
    'positive-muted': 'oklch(0.6 0.15 160 / 12%)',
    'negative-muted': 'oklch(0.58 0.22 20 / 11%)',
  },
  dark: {
    background: n[975],
    foreground: n[100],
    card: n[900],
    'card-foreground': n[100],
    popover: n[850],
    'popover-foreground': n[100],
    primary: ap[400],
    'primary-foreground': n[975],
    secondary: n[750],
    'secondary-foreground': n[100],
    muted: n[800],
    'muted-foreground': n[400],
    accent: n[800],
    'accent-foreground': n[100],
    destructive: r[400],
    'destructive-foreground': n[25],
    border: 'oklch(1 0 0 / 12%)',
    input: 'oklch(1 0 0 / 16%)',
    ring: ap[400],
    'chart-1': ap[400],
    'chart-2': az[400],
    'chart-3': palette.teal[400],
    'chart-4': palette.violet[400],
    'chart-5': r[400],
    sidebar: n[900],
    'sidebar-foreground': n[100],
    'sidebar-primary': ap[400],
    'sidebar-primary-foreground': n[975],
    'sidebar-accent': n[800],
    'sidebar-accent-foreground': n[100],
    'sidebar-border': 'oklch(1 0 0 / 12%)',
    'sidebar-ring': ap[400],

    'primary-text': ap[300],
    chrome: n[900],
    'chrome-foreground': n[300],
    grid: n[925],
    'grid-chrome': n[800],
    'grid-toolbar': n[850],
    success: g[400],
    'success-foreground': n[975],
    warning: y[400],
    'warning-foreground': n[975],
    info: az[400],
    'info-foreground': n[975],
    positive: g[400],
    negative: r[400],
    'positive-muted': 'oklch(0.75 0.17 160 / 13%)',
    'negative-muted': 'oklch(0.67 0.21 15 / 14%)',
  },
};

/**
 * Corner radius. Everything is 2px, a crisp, precise look suited to dense data UIs. Only round
 * things stay round: avatars, pills (badges, tags) and switches use `radius.full`.
 */
export const radius = {
  base: '2px',
  full: '9999px',
} as const;

export const fonts = {
  sans: "'Geist Variable', 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'Geist Mono Variable', 'Geist Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
} as const;

/** Type scale in px, tuned for dense screens: 13px body, 12px labels. */
export const fontSize = {
  xs: 11,
  sm: 12,
  base: 13,
  md: 14,
  lg: 16,
  xl: 20,
  '2xl': 24,
  '3xl': 30,
  '4xl': 38,
} as const;

export const shadow: Record<ColorScheme, { sm: string; md: string; lg: string }> = {
  light: {
    sm: '0 1px 2px 0 oklch(0.2 0.02 260 / 6%)',
    md: '0 4px 12px -2px oklch(0.2 0.02 260 / 10%), 0 1px 3px oklch(0.2 0.02 260 / 6%)',
    lg: '0 16px 40px -8px oklch(0.2 0.02 260 / 18%), 0 2px 6px oklch(0.2 0.02 260 / 6%)',
  },
  dark: {
    sm: '0 1px 2px 0 oklch(0 0 0 / 40%)',
    md: '0 4px 12px -2px oklch(0 0 0 / 50%), 0 0 0 1px oklch(1 0 0 / 4%)',
    lg: '0 16px 40px -8px oklch(0 0 0 / 60%), 0 0 0 1px oklch(1 0 0 / 5%)',
  },
};
