/**
 * Every panel usable by keyboard alone, and clean under axe (WCAG 2.1 A and AA), in headless
 * Chromium: the grid and its toolbars, the column sheet, the column list, rules, saved filters,
 * alerts, calculated columns, grid options, the command palette, the assistant, the layout menu and
 * dialog, and the alert bell. Each panel opens from the keyboard, takes Tab without losing focus
 * outside it, and Escape closes it and puts focus back where it was.
 */
import axe from 'axe-core';
import { computeAccessibleName } from 'dom-accessibility-api';
import type { GridApi } from 'ag-grid-community';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
import seed from '../../demo/seed.json';
import '../../demo/styles.css';
import { DataGrid } from '../../src';

const still = document.createElement('style');
still.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }';
document.head.append(still);

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

const MOD = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

async function show(): Promise<GridApi<Order>> {
  let api: GridApi<Order> | null = null;
  // A desktop window: narrower, the format toolbar folds its buttons into “More formatting”.
  await page.viewport(1440, 900);
  document.documentElement.classList.add('dark');
  document.documentElement.lang = 'en';
  const host = document.createElement('main');
  host.className = 'bg-background text-xs';
  host.style.cssText = 'height: 620px; padding: 4px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(
    <DataGrid<Order>
      title="Orders"
      gridId="a11y"
      seed={seed as never}
      studio={() => import('@widgetstools/datagrid-studio')}
      assistant={{ url: '/never-called' }}
      gridOptions={{ rowData: makeOrders(20), columnDefs, getRowId: (p) => p.data.orderId }}
      onGridReady={(a) => (api = a)}
    />,
  );
  await expect.element(page.getByRole('gridcell', { name: 'ORD-000001' })).toBeVisible();
  return api!;
}

/** Puts keyboard focus on a cell, as arrow keys would. */
async function focusCell(api: GridApi<Order>, col = 'price') {
  api.setFocusedCell(0, col);
  await frame();
  expect(document.activeElement?.closest('.ag-cell')?.getAttribute('col-id')).toBe(col);
}

/** axe's WCAG 2.1 A and AA rules on an element; the violations, one line each. */
async function audit(el: Element): Promise<string[]> {
  const result = await axe.run(el, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
  return result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} — ${n.failureSummary?.split('\n')[1]?.trim() ?? v.help}`));
}

/**
 * Presses Tab until focus comes back to where it started (or `max` presses), and returns what it
 * landed on. Focus that leaves `within` fails, as does landing on something without a name.
 */
async function tabCycle(within: Element, max = 80): Promise<string[]> {
  const seen: string[] = [];
  const first = document.activeElement;
  for (let i = 0; i < max; i++) {
    await userEvent.keyboard('{Tab}');
    const el = document.activeElement as HTMLElement | null;
    if (!el || !within.contains(el)) throw new Error(`Tab left the panel after ${seen.join(' → ')}: now on ${el?.outerHTML.slice(0, 120)}`);
    if (el === first && i > 0) break;
    seen.push(nameOf(el));
  }
  return seen;
}

function nameOf(el: HTMLElement): string {
  return `${el.getAttribute('role') ?? el.tagName.toLowerCase()} “${computeAccessibleName(el).slice(0, 30)}”`;
}

const dialog = (name?: RegExp) =>
  [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].find((d) => !name || name.test(d.getAttribute('aria-label') ?? d.textContent ?? ''));

const open = async (api: GridApi<Order>, key: string) => {
  await focusCell(api);
  await userEvent.keyboard(`{${MOD}>}${key}{/${MOD}}`);
  await expect.poll(() => dialog()).toBeTruthy();
  await frame();
  return dialog()!;
};

/** Opens a palette entry with the keyboard: ⌘K, type, Enter on the first match. */
async function fromPalette(api: GridApi<Order>, words: string) {
  await open(api, 'k');
  await userEvent.keyboard(words);
  await frame();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => dialog()?.getAttribute('aria-label') ?? dialog()?.querySelector('h2')?.textContent).not.toMatch(/Command palette/);
  await new Promise((r) => setTimeout(r, 300));
  return dialog()!;
}

/** The panel passes axe, Tab stays inside it on named controls, and Escape gives focus back to the grid. */
async function check(panel: Element, minStops = 3) {
  expect(await audit(panel)).toEqual([]);
  const stops = await tabCycle(panel);
  expect(stops.length, stops.join(' → ')).toBeGreaterThanOrEqual(minStops);
  expect(
    stops.filter((s) => s.endsWith('“”')),
    'controls without a name',
  ).toEqual([]);
  // Escape closes what is on top first: a tooltip shown on the focused control, completions in an
  // expression; and in a field with text it leaves the field. The next one closes the panel.
  const first = () => !!document.querySelector('[role="tooltip"]') || !dialog()!.contains(document.activeElement) || document.activeElement!.matches('input, textarea, .cm-content');
  for (let i = 0, more = true; i < 3 && dialog() && more; i++) {
    more = first();
    await userEvent.keyboard('{Escape}');
    await frame();
  }
  await expect.poll(() => dialog()).toBeUndefined();
  await expect.poll(() => document.activeElement?.closest('.ag-cell')?.getAttribute('col-id'), { message: `focus on ${document.activeElement?.outerHTML.slice(0, 100)}` }).toBe('price');
}

it('reaches every toolbar control from the keyboard, each with a name, and passes axe in dark and light', async () => {
  const api = await show();
  expect(await audit(document.querySelector('main')!)).toEqual([]);
  document.documentElement.classList.remove('dark');
  await frame();
  expect(await audit(document.querySelector('main')!)).toEqual([]);

  // With a cell chosen, so the format buttons, which act on its column, are enabled.
  await focusCell(api);
  document.querySelector<HTMLElement>('.wt-datagrid button')!.focus();
  const stops: string[] = [nameOf(document.activeElement as HTMLElement)];
  for (let i = 0; i < 120; i++) {
    await userEvent.keyboard('{Tab}');
    const el = document.activeElement as HTMLElement;
    if (el.closest('.ag-root-wrapper') && el.closest('.ag-cell, .ag-header-cell')) break;
    stops.push(nameOf(el));
  }
  expect(
    stops.filter((s) => s.endsWith('“”')),
    'controls without a name',
  ).toEqual([]);
  for (const name of ['Layout', 'Customize', 'Grid options', 'Ask', 'Bold', 'Font size', 'Number format', 'Filter'])
    expect(
      stops.some((s) => s.includes(name)),
      `${name} in ${stops.join(' → ')}`,
    ).toBe(true);
});

it('opens the column sheet with ⌘I and the palette with ⌘K, and closes them with Escape', async () => {
  const api = await show();
  await check(await open(api, 'i'), 10);
  await check(await open(api, 'k'), 1);
});

it('opens the assistant with ⌘J', async () => {
  const api = await show();
  await check(await open(api, 'j'), 3);
});

// The fewest Tab stops each panel has as it opens: with nothing in it yet, rules has only “New rule”.
it.each([
  ['the column list', 'All columns and groups', 3],
  ['rules', 'Rules', 1],
  ['saved filters', 'Saved filters', 2],
  ['alerts', 'Alerts', 1],
  ['a new calculated column', 'Add calculated column', 3],
  ['grid options', 'Grid options', 3],
])('opens %s from the palette by keyboard', async (_, words, min) => {
  const api = await show();
  await check(await fromPalette(api, words), min);
});

it('opens the layout menu and its dialog by keyboard, and gives focus back', async () => {
  await show();
  const button = document.querySelector<HTMLElement>('button[aria-label="Layout"]')!;
  button.focus();
  await userEvent.keyboard('{Enter}');
  const menu = await expect
    .poll(() => document.querySelector('[role="menu"]'))
    .toBeTruthy()
    .then(() => document.querySelector('[role="menu"]')!);
  expect(await audit(menu)).toEqual([]);
  expect(menu.contains(document.activeElement)).toBe(true);
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(button);

  await userEvent.keyboard('{Enter}');
  await frame();
  for (let i = 0; i < 30 && !/History, import and export/.test(document.activeElement?.textContent ?? ''); i++) await userEvent.keyboard('{ArrowDown}');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => dialog()).toBeTruthy();
  const box = dialog()!;
  expect(await audit(box)).toEqual([]);
  const stops = await tabCycle(box);
  expect(stops.length).toBeGreaterThanOrEqual(3);
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => dialog()).toBeUndefined();
  await expect.poll(() => document.activeElement).toBe(button);
});
