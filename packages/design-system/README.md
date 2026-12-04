# @widgetstools/design-system

The Widgetstools design system: one set of tokens, in light and dark, for dense data and trading
screens. It is built to drop into a **shadcn/ui + Tailwind v4** project and ships matching
**AG Grid themes**.

- **Colors** in OKLCH: charcoal neutrals with an apricot accent and exchange-style green and red;
  shadcn's semantic variables (`--background`, `--primary`, `--border`, …) plus
  chrome, status (`success`, `warning`, `info`) and trading colors (`positive`, `negative`).
- **Shape:** every corner is **2px**. Only avatars, pills (badges, tags) and switches are round
  (`rounded-full`).
- **Type:** Geist for text, Geist Mono for codes and prices, tabular figures in grids.
- **AG Grid:** a theme built from parameters, with `light` and `dark` modes, and one that reads the
  CSS variables so it follows any shadcn theme.

Run the showcase (every token, shadcn components, and the data grid in both themes):

```bash
npm run dev:design-system
```

## What's in the package

| Import | What it is |
|---|---|
| `@widgetstools/design-system/tailwind.css` | Tailwind v4 + shadcn setup: the tokens, `@theme inline` mapping, `dark` variant, base styles |
| `@widgetstools/design-system/tokens.css` | Just the CSS variables, for apps without Tailwind |
| `@widgetstools/design-system/fonts.css` | Geist and Geist Mono (optional) |
| `@widgetstools/design-system` | Tokens as JS (`colors`, `palette`, `radius`, `fonts`, …) and color-scheme helpers |
| `@widgetstools/design-system/ag-grid` | AG Grid themes and parameters (needs `ag-grid-community`) |
| `@widgetstools/design-system/react` | `useColorScheme()` hook (needs React) |

## Use with shadcn/ui

1. Set up shadcn as usual (`npx shadcn@latest init`), with CSS variables on.
2. Replace the color and radius block shadcn generated in your global CSS file (the `:root`, `.dark`
   and `@theme inline` sections) with the design system:

   ```css
   @import 'tailwindcss';
   @import 'tw-animate-css';
   @import '@widgetstools/design-system/fonts.css';
   @import '@widgetstools/design-system/tailwind.css';
   ```

3. Add shadcn components as usual (`npx shadcn@latest add button card input`). They use the
   design system's tokens with no changes.

Dark mode follows shadcn's convention, the `dark` class on `<html>`, so next-themes or any shadcn
theme toggle works. Every `rounded-*` utility (`rounded-md`, `rounded-xl`, …) resolves to 2px;
`rounded-full` is untouched, so shadcn's Avatar and Switch stay round. Make a badge a pill by giving
it `rounded-full`.

The extra tokens are Tailwind colors too: `bg-chrome`, `text-positive`, `bg-negative-muted`,
`text-warning-foreground`, and so on.

## Tokens

| Token | Use |
|---|---|
| `background`, `foreground` | Page |
| `card`, `popover` (+ `-foreground`) | Panels, menus |
| `chrome`, `chrome-foreground` | Headers, toolbars, side bars around data |
| `grid`, `grid-chrome` | Data grid body, and its header rows, side bar and toolbars. In dark mode a lifted panel tone, so dense tables stay readable |
| `primary` (+ `-foreground`) | Apricot fill: main actions, active tabs, selection, focus. Dark text sits on it |
| `primary-text` | Apricot for text and icons on normal surfaces or apricot tints (`text-primary-text`). Use it instead of `text-primary`, which is too light to read on white |
| `secondary`, `muted`, `accent` (+ `-foreground`) | Quiet surfaces, secondary text, hover |
| `destructive` (+ `-foreground`) | Destructive actions, errors |
| `success`, `warning`, `info` (+ `-foreground`) | Status |
| `positive`, `negative`, `positive-muted`, `negative-muted` | Price up/down, buy/sell, P&L, flashes |
| `border`, `input`, `ring` | Lines and focus |
| `chart-1` … `chart-5`, `sidebar-*` | shadcn charts and sidebar |

Other variables: `--radius` (2px), `--radius-pill`, `--wt-font-sans`, `--wt-font-mono`,
`--wt-shadow-sm|md|lg`.

Change a value in `src/tokens.ts`, then run `npm run css` to regenerate `css/tokens.css` and
`css/tailwind.css` (a test fails if they drift apart).

Force a scheme on part of a page with the `light` or `dark` class:

```html
<aside class="dark">…always dark…</aside>
```

## AG Grid

```ts
import { agGridTheme } from '@widgetstools/design-system/ag-grid';

createGrid(el, { theme: agGridTheme, columnDefs, rowData });
```

`agGridTheme` is Quartz with the design system's parameters and two modes, `light` and `dark`. AG Grid
picks the mode from `data-ag-theme-mode` on `<html>` or `<body>`. Keep it in step with the `dark`
class with one call:

```ts
import { syncAgGridThemeMode } from '@widgetstools/design-system';

syncAgGridThemeMode(); // watches <html class="dark">, sets data-ag-theme-mode
```

(`applyColorScheme('dark')` and `useColorScheme()` set both for you.)

Adjust any parameter, for one or both modes:

```ts
import { createAgGridTheme } from '@widgetstools/design-system/ag-grid';

const theme = createAgGridTheme({
  params: { spacing: 4, rowHeight: 28 },
  dark: { oddRowBackgroundColor: { ref: 'backgroundColor', mix: 0.97, onto: 'foregroundColor' } },
});
```

The raw parameter objects are exported too (`agGridBaseParams`, `agGridParams.light`,
`agGridParams.dark`) for use with another base theme or AG Grid's theme builder.

**CSS-variable theme.** `agGridCssVarTheme` uses `var(--card)`, `var(--border)` and so on instead of
fixed values. It needs no mode handling, follows the `dark` class instantly, and picks up any other
shadcn theme loaded on the page. It needs `tokens.css` (or a shadcn theme) on the page.

Both themes add tabular figures and three cell classes: `wt-positive` and `wt-negative` (green/red
text, e.g. in `cellClassRules` for side or P&L) and `wt-mono` (Geist Mono, for ids and times).

## Color scheme helpers

```tsx
import { useColorScheme } from '@widgetstools/design-system/react';

function ThemeToggle() {
  const { scheme, resolved, setScheme, toggle } = useColorScheme(); // 'light' | 'dark' | 'system'
  return <button onClick={toggle}>{resolved === 'dark' ? 'Light' : 'Dark'} mode</button>;
}
```

`useColorScheme` applies the scheme to `<html>` (the `dark` class, AG Grid's mode and
`color-scheme`), follows the OS while set to `system`, and remembers the choice in localStorage.
Without React: `applyColorScheme(scheme)`, `getColorScheme()`, `getSystemColorScheme()`.

## Develop

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

```
packages/design-system/
├── src/
│   ├── tokens.ts          Source of truth: palette, semantic colors, radius, fonts, shadows
│   ├── ag-grid.ts         AG Grid parameters and themes
│   ├── color-scheme.ts    applyColorScheme, syncAgGridThemeMode, …
│   └── react.ts           useColorScheme
├── scripts/build-css.ts   Generates css/tokens.css and css/tailwind.css
├── css/                   tokens.css, tailwind.css (generated), fonts.css
├── demo/                  Showcase: Tailwind v4, shadcn components, the data grid
└── test/
```
