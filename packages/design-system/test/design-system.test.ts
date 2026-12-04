/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { agGridCssVarTheme, agGridParams, agGridTheme, createAgGridTheme } from '../src/ag-grid';
import { applyColorScheme, getColorScheme, syncAgGridThemeMode } from '../src/color-scheme';
import { colors, radius } from '../src/tokens';

/** The variables a shadcn/ui project's globals.css defines (new-york, Tailwind v4). */
const SHADCN_VARS = [
  'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'primary',
  'primary-foreground', 'secondary', 'secondary-foreground', 'muted', 'muted-foreground', 'accent',
  'accent-foreground', 'destructive', 'border', 'input', 'ring', 'chart-1', 'chart-2', 'chart-3',
  'chart-4', 'chart-5', 'sidebar', 'sidebar-foreground', 'sidebar-primary', 'sidebar-primary-foreground',
  'sidebar-accent', 'sidebar-accent-foreground', 'sidebar-border', 'sidebar-ring',
];

// Vitest runs from the package directory.
const css = (name: string) => readFileSync(resolve(process.cwd(), 'css', name), 'utf8');
const block = (text: string, selector: string) => {
  const start = text.indexOf(`${selector} {`);
  return text.slice(start, text.indexOf('\n}', start));
};

describe('tokens', () => {
  it('define every shadcn variable in both schemes, with the same keys', () => {
    for (const v of SHADCN_VARS) {
      expect(colors.light).toHaveProperty([v]);
      expect(colors.dark).toHaveProperty([v]);
    }
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });

  it('use a 2px default radius', () => {
    expect(radius.base).toBe('2px');
  });
});

describe('generated CSS', () => {
  const tokens = css('tokens.css');

  it('matches src/tokens.ts (run `npm run css` if this fails)', () => {
    const light = block(tokens, '.light');
    const dark = block(tokens, '.dark');
    for (const [k, v] of Object.entries(colors.light)) expect(light).toContain(`--${k}: ${v};`);
    for (const [k, v] of Object.entries(colors.dark)) expect(dark).toContain(`--${k}: ${v};`);
    expect(light).toContain('--radius: 2px;');
  });

  it('maps every token and radius into Tailwind, leaving rounded-full alone', () => {
    const tw = css('tailwind.css');
    for (const k of Object.keys(colors.light)) expect(tw).toContain(`--color-${k}: var(--${k});`);
    for (const r of ['sm', 'md', 'lg', 'xl', '2xl']) expect(tw).toContain(`--radius-${r}: var(--radius);`);
    expect(tw).not.toContain('--radius-full');
    expect(tw).toContain('@custom-variant dark (&:is(.dark *));');
  });
});

describe('AG Grid themes', () => {
  it('build light and dark parameters from the tokens', () => {
    expect(agGridParams.light.backgroundColor).toBe(colors.light.grid);
    expect(agGridParams.dark.backgroundColor).toBe(colors.dark.grid);
    expect(agGridParams.dark.headerBackgroundColor).toBe(colors.dark['grid-chrome']);
    expect(agGridParams.dark.valueChangeDeltaUpColor).toBe(colors.dark.positive);
    expect(agGridParams.light.browserColorScheme).toBe('light');
  });

  it('create theme objects', () => {
    for (const theme of [agGridTheme, agGridCssVarTheme, createAgGridTheme({ params: { spacing: 4 } })]) {
      expect(typeof theme.withParams).toBe('function');
    }
  });
});

describe('color scheme helpers', () => {
  it('applyColorScheme sets the dark class, AG Grid mode and color-scheme', () => {
    const el = document.createElement('div');
    applyColorScheme('dark', el);
    expect(el.className).toBe('dark');
    expect(el.dataset.agThemeMode).toBe('dark');
    expect(el.style.colorScheme).toBe('dark');
    expect(getColorScheme(el)).toBe('dark');
    applyColorScheme('light', el);
    expect(el.classList.contains('dark')).toBe(false);
    expect(el.dataset.agThemeMode).toBe('light');
  });

  it('syncAgGridThemeMode mirrors the dark class until every caller stops', async () => {
    const el = document.createElement('div');
    const stopA = syncAgGridThemeMode(el);
    const stopB = syncAgGridThemeMode(el);
    expect(el.dataset.agThemeMode).toBe('light');
    el.classList.add('dark');
    await Promise.resolve();
    expect(el.dataset.agThemeMode).toBe('dark');
    stopA();
    el.classList.remove('dark');
    await Promise.resolve();
    expect(el.dataset.agThemeMode).toBe('light');
    stopB();
    el.classList.add('dark');
    await Promise.resolve();
    expect(el.dataset.agThemeMode).toBe('light');
  });
});
