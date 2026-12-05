/**
 * The grid's side of the assistant: what it shares with the endpoint the app mounts
 * (`@widgetstools/grid-assistant`), and reading back its stream of events.
 */
import type { GridApi } from 'ag-grid-community';
import type { AssistantColumn, AssistantContext, AssistantEvent, AssistantRequest, Layout, RowExplanation } from '@widgetstools/grid-config';

import type { ExpressionRuntime } from './expressions';

/** How the grid reaches the assistant, and what it keeps back. */
export interface AssistantSettings {
  /** The endpoint the app mounts, e.g. `/api/grid-assistant`. */
  url: string;
  /** Column ids never shared: left out of the columns, statistics and sample rows. */
  holdBack?: readonly string[];
  /** Sample rows shared with each request. Default 50. */
  sample?: number;
  /** Headers for each request, such as the app's own auth token. */
  headers?: () => HeadersInit | Promise<HeadersInit>;
}

const TOP = 8;

/** Smallest, largest and mean of numbers; the most common values of anything else. */
function statsOf(values: unknown[], numeric: boolean): AssistantColumn['stats'] {
  const present = values.filter((v) => v != null && v !== '');
  const empty = values.length - present.length;
  if (numeric) {
    const nums = present.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (!nums.length) return { empty };
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (const n of nums) ((min = Math.min(min, n)), (max = Math.max(max, n)), (sum += n));
    return { min, max, mean: Math.round((sum / nums.length) * 100) / 100, ...(empty && { empty }) };
  }
  const counts = new Map<string, number>();
  for (const v of present) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, TOP);
  return { distinct: counts.size, top, ...(empty && { empty }) };
}

/** The grid as the assistant sees it now: columns with statistics, the layout, and sample rows. */
export function gridContext<TData>(
  api: GridApi<TData>,
  expressions: ExpressionRuntime<TData>,
  layout: Layout,
  settings: AssistantSettings,
  meta: { gridId: string; title: string; layoutName?: string },
): AssistantContext {
  const held = new Set(settings.holdBack ?? []);
  const all = expressions.columns();
  const columns = all.filter((c) => !held.has(c.id));
  const values = new Map(columns.map((c) => [c.id, [] as unknown[]]));
  let rowCount = 0;
  api.forEachNode((node) => {
    if (!node.data) return;
    rowCount++;
    for (const c of columns) values.get(c.id)!.push(api.getCellValue({ rowNode: node, colKey: c.id }));
  });
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; rows.length < (settings.sample ?? 50) && i < api.getDisplayedRowCount(); i++) {
    const node = api.getDisplayedRowAtIndex(i);
    if (!node?.data) continue;
    rows.push(Object.fromEntries(columns.map((c) => [c.id, api.getCellValue({ rowNode: node, colKey: c.id })])));
  }
  return {
    ...meta,
    rowCount,
    columns: columns.map((c) => ({ ...c, stats: statsOf(values.get(c.id)!, c.type === 'number') })),
    layout,
    rows,
    heldBack: all.filter((c) => held.has(c.id)).map((c) => c.name),
  };
}

/**
 * Requests to start from, made from the grid's own columns: color a column that goes both ways by
 * its sign, show a large one in millions, alert on a price.
 */
export function starters(ctx: AssistantContext): string[] {
  const numbers = ctx.columns.filter((c) => c.type === 'number' && c.stats?.min !== undefined);
  const signed = numbers.find((c) => c.stats!.min! < 0 && c.stats!.max! > 0);
  const large = numbers.find((c) => c.stats!.max! >= 1_000_000 && c !== signed);
  const price = numbers.find((c) => /price|px|rate|yield/i.test(c.name)) ?? numbers.find((c) => c !== signed && c !== large);
  return [signed && `Color ${signed.name} by sign`, large && `Show ${large.name} in millions`, price && `Alert when ${price.name} jumps`].filter((s): s is string => !!s);
}

/** Why the focused row looks the way it does: the rules that hold for it. */
export function explainFocusedRow<TData>(api: GridApi<TData>, expressions: ExpressionRuntime<TData>): RowExplanation | null {
  const cell = api.getFocusedCell();
  const node = cell ? api.getDisplayedRowAtIndex(cell.rowIndex) : undefined;
  if (!node?.data) return null;
  const first = api.getAllDisplayedColumns()[0];
  const label = first ? String(api.getCellValue({ rowNode: node, colKey: first, useFormatter: true }) ?? '') : `Row ${cell!.rowIndex + 1}`;
  return { label, rules: expressions.explain(node.data) };
}

/**
 * Sends one request and calls `onEvent` with each event as it arrives. Network and server
 * failures come through as an `error` event, never a throw (except an abort).
 */
export async function askAssistant(settings: AssistantSettings, request: AssistantRequest, onEvent: (e: AssistantEvent) => void, signal: AbortSignal): Promise<void> {
  let response: Response;
  try {
    response = await fetch(settings.url, { method: 'POST', headers: { 'content-type': 'application/json', ...(await settings.headers?.()) }, body: JSON.stringify(request), signal });
  } catch (e) {
    if (signal.aborted) throw e;
    return onEvent({ type: 'error', message: 'Can’t reach the assistant. Check the connection and try again.' });
  }
  if (!response.ok || !response.body) return onEvent({ type: 'error', message: (await response.text().catch(() => '')) || `The assistant failed (${response.status}).` });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as AssistantEvent);
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as AssistantEvent);
}
