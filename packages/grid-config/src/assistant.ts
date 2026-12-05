/**
 * The Grid Studio assistant's wire format, shared by the endpoint the app mounts
 * (`@widgetstools/grid-assistant`) and the grid: what the grid tells it, what it streams back, and
 * the check every proposal passes before anyone sees it.
 */
import { diffLayouts } from './diff';
import { checkExpr, type ExprColumn } from './expr';
import type { Layout } from './layout';
import { applyOp, explainOp, parseOp, type Op } from './ops';

/** One column as the assistant sees it, with a summary of its values in the grid now. */
export interface AssistantColumn extends ExprColumn {
  /** Numbers: smallest, largest, mean. Text: the most common values, with counts. */
  stats?: { min?: number; max?: number; mean?: number; distinct?: number; top?: [string, number][]; empty?: number };
}

/** What the grid shares with the assistant on each request. Columns the app holds back are left out. */
export interface AssistantContext {
  gridId: string;
  title: string;
  layoutName?: string;
  rowCount: number;
  columns: AssistantColumn[];
  layout: Layout;
  /** Sample rows (50 by default), held-back columns removed. */
  rows: Record<string, unknown>[];
  /** Names of the columns the app holds back, so the assistant can say it can't see them. */
  heldBack: string[];
}

/** A conversation turn as the endpoint keeps it: the grid sends the history back each time. */
export type AssistantHistory = unknown[];

/** What the grid sends the endpoint. */
export interface AssistantRequest {
  prompt: string;
  context: AssistantContext;
  history?: AssistantHistory;
}

/** A set of changes the assistant proposes: previewed in the grid, applied only by the person. */
export interface Proposal {
  id: string;
  /** One line on what the set does. */
  summary: string;
  ops: Op[];
  /** Each operation in words, as undo and history say it. */
  operations: string[];
  /** Operations that take something away (a rule, a column format, an alert): Apply asks again. */
  confirm: boolean;
}

/** The endpoint's stream: newline-separated JSON, one event per line. */
export type AssistantEvent =
  { type: 'text'; text: string } | { type: 'status'; text: string } | { type: 'proposal'; proposal: Proposal } | { type: 'error'; message: string } | { type: 'done'; history: AssistantHistory };

/** Why a row looks the way it does: the rules that hold for it, top to bottom, with the values they read. */
export interface RowExplanation {
  /** The row, named by its first column shown: "ORD-000012". */
  label: string;
  rules: { id: string; name: string; target: string; when: string; columns?: string[]; off?: boolean; values: [string, unknown][] }[];
}

/** Operations that remove or clear something: applying them always asks again. */
export const isRemoval = (op: Op) => /remove|clear|reset/i.test(op.op);

/**
 * Which of these operations take something away, applied in turn to `layout`: by name (a remove,
 * clear or reset), or by what they do (a format set to nothing removes the column's format).
 */
export function removals(layout: Layout, ops: readonly Op[]): boolean[] {
  let at = layout;
  return ops.map((op) => {
    const next = applyOp(at, op);
    const removed = isRemoval(op) || diffLayouts(at, next).some((d) => d.kind === 'removed');
    at = next;
    return removed;
  });
}

/** The columns an expression in this layout can name: the grid's, then its calculated ones. */
export function expressionColumns(layout: Layout, base: readonly ExprColumn[]): ExprColumn[] {
  const cols = [...base];
  for (const calc of Object.values(layout.calculated ?? {})) {
    const r = checkExpr(calc.expression, [...cols, ...Object.values(layout.calculated ?? {}).map((c) => ({ id: c.name, name: c.name }))]);
    cols.push({ id: calc.name, name: calc.name, ...(r.type && { type: r.type }) });
  }
  return cols;
}

/** Every expression in a layout, with where it is. */
function expressionsOf(layout: Layout): { where: string; src: string }[] {
  const out: { where: string; src: string }[] = [];
  for (const [id, c] of Object.entries(layout.calculated ?? {})) out.push({ where: `calculated column ${c.name || id}`, src: c.expression });
  for (const r of layout.rules ?? []) out.push({ where: `rule ${r.name}`, src: r.when });
  for (const a of layout.alerts ?? []) out.push({ where: `alert ${a.name}`, src: a.when });
  for (const v of layout.views ?? []) out.push({ where: `saved filter ${v.name}`, src: v.when });
  return out;
}

/**
 * Checks proposed operations against the grid: each one's shape, then that the layout they make
 * has no expression that fails to parse, names a column that isn't there, or has the wrong type.
 * Only expressions the operations added or changed are checked, so an old broken rule doesn't block
 * a new one.
 */
export function checkProposal(
  layout: Layout,
  input: unknown[],
  columns: readonly ExprColumn[],
): { ok: true; ops: Op[]; layout: Layout; operations: string[]; changes: string[] } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const ops: Op[] = [];
  input.forEach((raw, i) => {
    try {
      ops.push(parseOp(raw));
    } catch (e) {
      const issues = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues;
      for (const x of issues ?? [{ path: [], message: (e as Error).message }])
        problems.push(`ops[${i}]${x.path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('')}: ${x.message}`);
    }
  });
  if (problems.length) return { ok: false, problems };
  let after = layout;
  for (const [i, op] of ops.entries()) {
    try {
      after = applyOp(after, op);
    } catch (e) {
      problems.push(`ops[${i}] (${op.op}): ${(e as Error).message}`);
    }
  }
  if (problems.length) return { ok: false, problems };
  const before = new Set(expressionsOf(layout).map((x) => `${x.where}\n${x.src}`));
  const cols = expressionColumns(after, columns);
  for (const x of expressionsOf(after)) {
    if (before.has(`${x.where}\n${x.src}`)) continue;
    const r = checkExpr(x.src, cols);
    for (const issue of r.issues) problems.push(`${x.where}: ${issue.message}${issue.fix ? ` (did you mean ${issue.fix.insert}?)` : ''} in ${x.src}`);
  }
  if (problems.length) return { ok: false, problems };
  const name = new Map(columns.map((c) => [c.id, c.name]));
  const ctx = { columnName: (id: string) => name.get(id) ?? id };
  return {
    ok: true,
    ops,
    layout: after,
    operations: ops.map((op) => explainOp(op, ctx)),
    changes: diffLayouts(layout, after, ctx).map((d) => `${d.subject}: ${d.kind}${d.detail ? ` (${d.detail})` : ''}`),
  };
}
