import type { GridApi } from 'ag-grid-community';
import { ALERT_TOAST_LIMIT, ALERT_TOAST_WINDOW_MS, ExprError, type ExprColumn } from '@widgetstools/grid-config';

import type { Batch, CompiledAlert, ExpressionRuntime } from './expressions';
import type { AlertNotice } from './types';

/* ───────────── Messages ───────────── */

/** A piece of an alert message: plain text, or an expression to fill in, with an optional format. */
export type MessagePart = { text: string } | { src: string; format?: string };

const FORMAT = /^(\+)?0(?:\.(0+))?(%)?$/;

/**
 * Splits "{Symbol} moved {PCT_CHANGE([Price]):+0.0%}" into text and expressions. A bare column
 * name or id in braces reads that column; after a colon, 0, 0.00, +0.0% and the like format a number.
 */
export function splitMessage(template: string, columns: readonly ExprColumn[]): MessagePart[] {
  const out: MessagePart[] = [];
  // By name, or by id as expressions also read them: [Price] still works once the header says Px.
  const byName = new Map([...columns.map((c) => [c.id.toLowerCase(), c.name] as const), ...columns.map((c) => [c.name.toLowerCase(), c.name] as const)]);
  let i = 0;
  while (i < template.length) {
    const open = template.indexOf('{', i);
    const close = open < 0 ? -1 : template.indexOf('}', open);
    if (open < 0 || close < 0) {
      out.push({ text: template.slice(i) });
      break;
    }
    if (open > i) out.push({ text: template.slice(i, open) });
    let src = template.slice(open + 1, close).trim();
    let format: string | undefined;
    const colon = src.lastIndexOf(':');
    if (colon > 0 && FORMAT.test(src.slice(colon + 1).trim())) {
      format = src.slice(colon + 1).trim();
      src = src.slice(0, colon).trim();
    }
    const column = byName.get(src.toLowerCase());
    out.push({ src: column ? `[${column}]` : src, ...(format && { format }) });
    i = close + 1;
  }
  return out;
}

/** A value as message text, with a format like +0.0% for numbers. */
export function formatValue(v: unknown, format?: string): string {
  if (v instanceof ExprError) return v.code;
  if (v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v))) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return v.toLocaleString();
  if (typeof v !== 'number') return String(v);
  const f = format?.match(FORMAT);
  if (!f) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const digits = f[2]?.length ?? 0;
  const text = (f[3] ? v * 100 : v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${f[1] && v > 0 ? '+' : ''}${text}${f[3] ?? ''}`;
}

/* ───────────── Notices ───────────── */

export type { AlertNotice };

const LOG_SIZE = 500;
let nextNotice = 0;
const SEVERITY = ['info', 'warning', 'critical'] as const;

/**
 * The notices of one grid: a log of the latest 500, snoozes, an unread count, and whoever listens
 * (the app, the studio). Toasts get fewer: at most `limit()` every 10 seconds, and none while
 * paused; what that holds back comes as one summary ("12 alerts: Big fill 8, Price spike 4") once a
 * slot frees or the pause ends. The log keeps every notice either way.
 */
export class AlertCenter {
  log: AlertNotice[] = [];
  unread = 0;
  paused = false;
  /** Changes with the log, the unread count and the pause, for the bell. */
  version = 0;
  private listeners = new Set<(n: AlertNotice | null) => void>();
  private toastListeners = new Set<(n: AlertNotice) => void>();
  private changeListeners = new Set<() => void>();
  private snoozed = new Map<string, number>();
  private sent: number[] = [];
  private held: AlertNotice[] = [];
  /** Over the limit lately: alerts are summed up until a quiet 10 seconds. */
  private summing = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly limit: () => number = () => ALERT_TOAST_LIMIT,
    private readonly now: () => number = Date.now,
  ) {}

  emit(n: Omit<AlertNotice, 'id' | 'at'> & { at?: number }) {
    if (n.alertId && this.isSnoozed(n.alertId)) return;
    const notice: AlertNotice = { ...n, id: ++nextNotice, at: n.at ?? this.now() };
    this.log = [notice, ...this.log].slice(0, LOG_SIZE);
    this.unread = Math.min(this.unread + 1, LOG_SIZE);
    for (const fn of this.listeners) fn(notice);
    this.toast(notice);
    this.changed();
  }

  /** Hears each new notice, and null when the log is cleared. */
  subscribe(fn: (n: AlertNotice | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Hears the notices to show as toasts: within the limit, not paused, and the summaries of the rest. */
  onToast(fn: (n: AlertNotice) => void): () => void {
    this.toastListeners.add(fn);
    return () => this.toastListeners.delete(fn);
  }

  /** Hears any change to the log, the unread count or the pause. */
  onChange = (fn: () => void): (() => void) => {
    this.changeListeners.add(fn);
    return () => void this.changeListeners.delete(fn);
  };
  getVersion = () => this.version;
  private changed() {
    this.version++;
    for (const fn of this.changeListeners) fn();
  }

  clear() {
    this.log = [];
    this.unread = 0;
    for (const fn of this.listeners) fn(null);
    this.changed();
  }

  markRead() {
    if (!this.unread) return;
    this.unread = 0;
    this.changed();
  }

  /** Holds every toast back while paused; resuming shows one summary of what came meanwhile. */
  pause(on: boolean) {
    if (on === this.paused) return;
    this.paused = on;
    if (!on) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.flush();
    }
    this.changed();
  }

  snooze(alertId: string, ms: number) {
    this.snoozed.set(alertId, Date.now() + ms);
  }

  isSnoozed(alertId: string) {
    return (this.snoozed.get(alertId) ?? 0) > Date.now();
  }

  destroy() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private send(n: AlertNotice) {
    this.sent.push(this.now());
    for (const fn of this.toastListeners) fn(n);
  }

  /** Toast slots left in the last 10 seconds. */
  private free() {
    const now = this.now();
    this.sent = this.sent.filter((t) => t > now - ALERT_TOAST_WINDOW_MS);
    return Math.max(0, this.limit() - this.sent.length);
  }

  private toast(n: AlertNotice) {
    if (!this.paused && !this.summing && this.free()) return this.send(n);
    this.held.push(n);
    if (this.paused) return;
    this.summing = true;
    this.later((this.sent[0] ?? this.now()) + ALERT_TOAST_WINDOW_MS - this.now());
  }

  private later(ms: number) {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        if (!this.paused) this.flush();
      },
      Math.max(0, ms),
    );
  }

  /**
   * One toast for everything held back: itself when only one, else a summary. While alerts keep
   * coming, they keep being summed up, once every 10 seconds; a quiet 10 seconds ends that.
   */
  private flush() {
    if (!this.held.length) return void (this.summing = false);
    if (!this.free()) return this.later((this.sent[0] ?? this.now()) + ALERT_TOAST_WINDOW_MS - this.now());
    const held = this.held;
    this.held = [];
    this.summing = true;
    this.later(ALERT_TOAST_WINDOW_MS);
    if (held.length === 1) return this.send(held[0]!);
    const byName = new Map<string, number>();
    for (const h of held) byName.set(h.name, (byName.get(h.name) ?? 0) + 1);
    const names = [...byName].sort((a, b) => b[1] - a[1]);
    const parts = names.slice(0, 3).map(([name, k]) => `${name} ${k}`);
    if (names.length > 3) parts.push(`${names.length - 3} more`);
    const severity = SEVERITY[Math.max(...held.map((h) => SEVERITY.indexOf(h.severity)))]!;
    this.send({ id: ++nextNotice, alertId: null, name: 'Held back', severity, message: `${held.length} alerts: ${parts.join(', ')}`, at: this.now(), count: held.length });
  }
}

/* ───────────── Watching ───────────── */

const QUIET_MS = 30_000;
/** At most this long per frame on row alerts; the rest waits for the next frame. */
export const ALERT_BUDGET_MS = 2;

interface AlertState {
  compiled: CompiledAlert;
  /** Row alerts: each row's last result. Book alerts: under ''. */
  truth: Map<string, boolean>;
  quietUntil: Map<string, number>;
}

/**
 * Checks alerts as rows change. Row alerts check only the rows a batch changed, at most
 * `ALERT_BUDGET_MS` a frame, and fire for a row when its condition turns true; book alerts check
 * after each batch and fire when theirs turns true. New row data, and a changed alert, only note
 * where things stand: nothing fires for what was already true.
 */
export class AlertWatcher<TData = any> {
  private states = new Map<string, AlertState>();
  private queue: { row: TData; id: string }[] = [];
  private frame = 0;
  private live = true;
  private readonly unsubscribe: () => void;
  private readonly unhearCompile: () => void;

  constructor(
    private readonly runtime: ExpressionRuntime<TData>,
    private readonly api: GridApi<TData>,
    private readonly center: AlertCenter,
    private readonly now: () => number = Date.now,
  ) {
    this.unsubscribe = runtime.onBatch((b) => this.onBatch(b));
    this.unhearCompile = runtime.onCompile(() => this.live && this.sync());
    this.sync();
  }

  destroy() {
    this.live = false;
    this.unsubscribe();
    this.unhearCompile();
    cancelAnimationFrame(this.frame);
  }

  /** The alerts as compiled now; a changed one starts from where its rows stand. */
  private sync(): AlertState[] {
    const list = this.runtime.alerts().filter((a) => !a.alert.off && a.when.ok);
    const next = new Map<string, AlertState>();
    for (const compiled of list) {
      const old = this.states.get(compiled.alert.id);
      if (old && old.compiled === compiled) {
        next.set(compiled.alert.id, old);
        continue;
      }
      const state: AlertState = { compiled, truth: new Map(), quietUntil: old?.compiled.alert.when === compiled.alert.when ? old.quietUntil : new Map() };
      const run = (compiled.when as { ok: true; expr: { run: (r: unknown) => unknown } }).expr.run;
      if (compiled.alert.scope === 'book') state.truth.set('', run(null) === true);
      else this.api.forEachNode((n) => n.data && state.truth.set(this.runtime.rowId(n.data), run(n.data) === true));
      next.set(compiled.alert.id, state);
    }
    this.states = next;
    return [...next.values()];
  }

  private onBatch(b: Batch<TData>) {
    if (!this.live) return;
    if (b.reload) {
      this.states.clear();
      this.queue = [];
      this.sync();
      return;
    }
    const states = this.sync();
    for (const s of states) if (s.compiled.alert.scope === 'book') this.check(s, null, '');
    if (!states.some((s) => s.compiled.alert.scope === 'row')) return;
    b.rows.forEach((row, i) => this.queue.push({ row, id: b.ids[i]! }));
    this.drain();
  }

  /** Checks queued rows until the budget is spent; the rest go on the next frame. */
  drain() {
    const start = performance.now();
    const rows = [...this.states.values()].filter((s) => s.compiled.alert.scope === 'row');
    let done = 0;
    while (done < this.queue.length) {
      const { row, id } = this.queue[done++]!;
      for (const s of rows) this.check(s, row, id);
      if (performance.now() - start >= ALERT_BUDGET_MS) break;
    }
    this.queue = this.queue.slice(done);
    if (this.queue.length && !this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (this.live) this.drain();
      });
    }
  }

  private check(s: AlertState, row: TData | null, id: string) {
    const { alert, when, message } = s.compiled;
    if (!when.ok) return;
    const truth = when.expr.run(row) === true;
    const was = s.truth.get(id) ?? false;
    s.truth.set(id, truth);
    if (!truth || was) return;
    const now = this.now();
    if ((s.quietUntil.get(id) ?? 0) > now) return;
    s.quietUntil.set(id, now + (alert.quietMs ?? QUIET_MS));
    const text = message.map((m) => ('text' in m ? m.text : m.expr ? formatValue(m.expr.run(row), m.format) : `{${m.src}}`)).join('');
    this.center.emit({ alertId: alert.id, name: alert.name, severity: alert.severity, message: text, at: now, ...(row && { rowId: id }) });
    if (alert.flash && row) {
      const node = this.api.getRowNode(id);
      if (node) this.api.flashCells({ rowNodes: [node] });
    }
  }

  /**
   * Shows the alert's toast now, as if it fired: for a row alert, the first row it holds for, or the
   * first row when none does. False when the condition holds nowhere.
   */
  test(alertId: string): boolean {
    const a = this.runtime.alerts().find((x) => x.alert.id === alertId);
    if (!a?.when.ok) return false;
    const run = a.when.expr.run;
    let row: TData | null = null;
    let holds = false;
    if (a.alert.scope === 'book') holds = run(null) === true;
    else {
      this.api.forEachNode((n) => {
        if (holds || !n.data) return;
        row ??= n.data;
        if (run(n.data) === true) ((row = n.data), (holds = true));
      });
    }
    const found = row as TData | null;
    const text = a.message.map((m) => ('text' in m ? m.text : m.expr ? formatValue(m.expr.run(found), m.format) : `{${m.src}}`)).join('');
    this.center.emit({ alertId: null, name: `${a.alert.name} (test)`, severity: a.alert.severity, message: text, ...(found !== null && { rowId: this.runtime.rowId(found) }) });
    return holds;
  }

  /** Rows still waiting for the next frame. */
  get pending() {
    return this.queue.length;
  }
}
