/**
 * The Grid Studio bridge, development only: connects a grid to the MCP server (`@widgetstools/
 * grid-mcp`) on localhost, so Copilot or Claude Code can read it and send it operations. Load it
 * behind `import.meta.env.DEV`, so production bundles never have it:
 *
 *   <DataGrid gridId="orders" bridge={import.meta.env.DEV ? () => import('@widgetstools/datagrid/bridge') : undefined} />
 */
import type { GridApi } from 'ag-grid-community';
import { diffLayouts, parseOp, type Layout, type LayoutController, type Op } from '@widgetstools/grid-config';

import { formatValue } from './alerts';
import type { ExpressionRuntime } from './expressions';

export const BRIDGE_URL = 'ws://127.0.0.1:7457';
const RETRY_MS = [1_000, 2_000, 5_000, 10_000];
const LAYOUT_EVERY_MS = 300;

/** Changes an MCP client made to the grid's layout, waiting for the person to keep or undo them. */
export interface LiveDraft {
  /** Who sent them: "claude-code", "Visual Studio Code". */
  from: string;
  /** What changed, in the change-list words of history and imports. */
  changes: string[];
  /** Keeps the changes as the layout's unsaved changes. */
  apply(): void;
  /** Puts the layout back as it was before them. */
  reject(): void;
}

export interface BridgeTarget<TData = any> {
  gridId: string;
  title: string;
  /** The grid now: it changes when the grid is recreated, and is null in between. */
  api: () => GridApi<TData> | null;
  layout: LayoutController;
  subscribe: (fn: () => void) => () => void;
  expressions: ExpressionRuntime<TData>;
  layoutName?: () => string | undefined;
  /** A draft arrived or grew (or null once applied or rejected): the grid shows it with Apply and Reject. */
  onDraft: (draft: LiveDraft | null) => void;
}

interface Socket {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
}

type Request = { id: number } & ({ type: 'ops'; ops: unknown[]; from: string } | { type: 'check'; expression: string } | { type: 'context'; sample: number });

/**
 * Connects one grid to the bridge, and keeps trying (1 s, then up to every 10 s) while the server is
 * not running. Returns a function that disconnects. Operations it gets show in the grid as one
 * draft per client until applied or rejected; each one is checked first, and a bad one changes
 * nothing.
 */
export function connectBridge<TData>(t: BridgeTarget<TData>, { url = BRIDGE_URL, socket = (u: string): Socket => new WebSocket(u) as unknown as Socket } = {}): () => void {
  let ws: Socket | null = null;
  let stopped = false;
  let tries = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let layoutTimer: ReturnType<typeof setTimeout> | undefined;
  let draft: { from: string; before: Layout; changes: string[] } | null = null;
  const columnName = (id: string) => t.layout.columnName?.(id) ?? id;

  const send = (msg: object) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));
  const rowCount = () => {
    let n = 0;
    t.api()?.forEachNode((node) => node.data && n++);
    return n;
  };
  const columns = () => t.expressions.columns().map(({ id, name, type }) => ({ id, name, type }));
  const hello = () => send({ type: 'hello', gridId: t.gridId, title: t.title, href: location.href, columns: columns(), rowCount: rowCount(), layout: t.layout.layout, layoutName: t.layoutName?.() });

  const showDraft = () => {
    if (!draft) return t.onDraft(null);
    const d = draft;
    t.onDraft({
      from: d.from,
      changes: d.changes,
      apply: () => ((draft = null), t.onDraft(null)),
      reject: () => {
        t.layout.replace(d.before, `Changes from ${d.from} rejected`);
        draft = null;
        t.onDraft(null);
      },
    });
  };

  const handle = (req: Request): unknown => {
    const api = t.api();
    if (!api && req.type !== 'ops') return { error: 'The grid is reloading: try again in a moment.' };
    if (req.type === 'check') {
      const r = t.expressions.check(req.expression);
      if (!r.ok) return { ok: false, issues: r.issues };
      if (r.expr.type === 'boolean') return { ok: true, type: 'boolean', ...t.expressions.count(r.expr) };
      return { ok: true, type: r.expr.type, values: t.expressions.preview(req.expression, 5).map((p) => ({ row: p.label, value: formatValue(p.value) })) };
    }
    if (req.type === 'context') {
      const rows: unknown[] = [];
      for (let i = 0; rows.length < req.sample && i < api!.getDisplayedRowCount(); i++) {
        const data = api!.getDisplayedRowAtIndex(i)?.data;
        if (data) rows.push(data);
      }
      return { gridId: t.gridId, title: t.title, layoutName: t.layoutName?.(), columns: columns(), rowCount: rowCount(), shown: api!.getDisplayedRowCount(), layout: t.layout.layout, rows };
    }
    const ops: Op[] = [];
    const problems: { path: string; message: string }[] = [];
    req.ops.forEach((input, i) => {
      try {
        ops.push(parseOp(input));
      } catch (e) {
        const issues = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues;
        problems.push(...(issues ?? [{ path: [], message: (e as Error).message }]).map((x) => ({ path: [`ops[${i}]`, ...x.path.map(String)].join('.'), message: x.message })));
      }
    });
    if (problems.length) return { applied: false, problems };
    const before = t.layout.layout;
    t.layout.apply(ops, `Changes from ${req.from}`);
    const changes = diffLayouts(before, t.layout.layout, { columnName }).map((d) => `${d.subject}: ${d.kind}${d.detail ? ` (${d.detail})` : ''}`);
    if (!changes.length) return { applied: true, changes, note: 'Nothing changed: the layout already had these settings.' };
    if (draft?.from !== req.from) draft = { from: req.from, before, changes: [] };
    draft.changes = diffLayouts(draft.before, t.layout.layout, { columnName }).map((d) => `${d.subject}: ${d.kind}${d.detail ? ` (${d.detail})` : ''}`);
    // Changes that undo the draft's own leave nothing to keep or reject.
    if (!draft.changes.length) draft = null;
    showDraft();
    return { applied: true, changes, note: 'Shown in the grid as a draft: the person applies or rejects it there, and saves the layout to keep it.' };
  };

  const open = () => {
    if (stopped) return;
    const s = socket(url);
    ws = s;
    s.onopen = () => ((tries = 0), hello());
    s.onmessage = (e) => {
      let req: Request;
      try {
        req = JSON.parse(String(e.data));
      } catch {
        return;
      }
      let result: unknown;
      try {
        result = handle(req);
      } catch (err) {
        result = { error: (err as Error).message };
      }
      send({ type: 'result', id: req.id, result });
    };
    s.onerror = () => {};
    s.onclose = () => {
      if (ws === s) ws = null;
      if (!stopped) retry = setTimeout(open, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    };
  };

  const unsubscribe = t.subscribe(() => {
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => send({ type: 'layout', layout: t.layout.layout, layoutName: t.layoutName?.(), rowCount: rowCount() }), LAYOUT_EVERY_MS);
  });
  open();

  return () => {
    stopped = true;
    clearTimeout(retry);
    clearTimeout(layoutTimer);
    unsubscribe();
    ws?.close();
    if (draft) t.onDraft(null);
  };
}
