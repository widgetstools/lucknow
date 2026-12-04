import { sameJson, type ColumnFormat, type TextFormat } from './format';
import { ALERT_TOAST_LIMIT, LAYOUT_STATE_KEYS, type Layout, type LayoutStateKey } from './layout';
import { describe, describeKey, type ExplainContext } from './ops';
import { TEMPLATES } from './presets';

/** One line of a change list, as history and import show it. */
export interface LayoutDifference {
  kind: 'added' | 'changed' | 'removed';
  /** What changed, in plain words: "Price cells", "Column widths". */
  subject: string;
  /** The change itself: "bold → not bold", "2 decimals". Empty when the subject says it all. */
  detail: string;
}

/** Plain names for the parts of grid state a layout keeps. */
export const LAYOUT_STATE_NAMES: Record<LayoutStateKey, string> = {
  columnOrder: 'Column order',
  columnSizing: 'Column widths',
  columnPinning: 'Pinned columns',
  columnVisibility: 'Hidden columns',
  columnGroup: 'Column groups',
  sort: 'Sort',
  filter: 'Filters',
  rowGroup: 'Row grouping',
  pivot: 'Pivot',
  aggregation: 'Aggregation',
};

/** Key-by-key changes between two text formats, e.g. ["aligned left → aligned right", "bold"]. */
function formatChanges(a: TextFormat | ColumnFormat = {}, b: TextFormat | ColumnFormat = {}): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => k !== 'header'));
  const out: string[] = [];
  for (const key of keys) {
    const before = (a as Record<string, unknown>)[key];
    const after = (b as Record<string, unknown>)[key];
    if (sameJson(before, after)) continue;
    if (before === undefined) out.push(describeKey(key, after));
    else if (after === undefined) out.push(describeKey(key, undefined));
    else out.push(`${describeKey(key, before)} → ${describeKey(key, after)}`);
  }
  return out;
}

/**
 * What it takes to go from layout `a` to layout `b`, as a list people can read. Columns come in
 * the order of `b`, then removed ones; grid state comes last.
 */
export function diffLayouts(a: Layout, b: Layout, ctx: ExplainContext = {}): LayoutDifference[] {
  const out: LayoutDifference[] = [];
  const name = (id: string) => ctx.columnName?.(id) ?? id;
  const ids = [...new Set([...Object.keys(b.columns), ...Object.keys(a.columns)])];

  for (const id of ids) {
    const before = a.columns[id]?.format;
    const after = b.columns[id]?.format;
    if (sameJson(before, after)) continue;
    if (!before && after) {
      out.push({ kind: 'added', subject: `${name(id)} format`, detail: describe(after) });
      continue;
    }
    if (before && !after) {
      out.push({ kind: 'removed', subject: `${name(id)} format`, detail: '' });
      continue;
    }
    const cells = formatChanges(before, after);
    if (cells.length) out.push({ kind: 'changed', subject: `${name(id)} cells`, detail: cells.join(', ') });
    const header = formatChanges(before?.header, after?.header);
    if (header.length) out.push({ kind: 'changed', subject: `${name(id)} header`, detail: header.join(', ') });
  }

  for (const id of ids) {
    const before = a.columns[id];
    const after = b.columns[id];
    const header = formatChanges(before?.header as TextFormat, after?.header as TextFormat);
    if (header.length) out.push({ kind: 'changed', subject: `${name(id)} header`, detail: header.join(', ') });
    const cb = before?.cells;
    const ca = after?.cells;
    const tb = a.columns[id]?.templates;
    const ta = b.columns[id]?.templates;
    if (!sameJson(tb, ta)) out.push({ kind: !tb ? 'added' : !ta ? 'removed' : 'changed', subject: `${name(id)} templates`, detail: (ta ?? []).map((t) => b.templates?.[t]?.name ?? TEMPLATES.find((x) => x.id === t)?.label ?? t).join(', ') });
    if (!sameJson(cb?.parts, ca?.parts)) out.push({ kind: 'changed', subject: `${name(id)} cell parts`, detail: (ca?.parts ?? ['value']).join(', ') });
    if (!sameJson({ ...cb, parts: 0 }, { ...ca, parts: 0 })) {
      const detail = [
        cb?.flash !== ca?.flash && (ca?.flash === 'tick' ? 'flash green up, red down' : ca?.flash === 'change' ? 'flash on change' : 'no flash'),
        !sameJson(cb?.pills, ca?.pills) && `${Object.keys(ca?.pills ?? {}).length} pill colors`,
        cb?.barOf !== ca?.barOf && (ca?.barOf ? `data bar against ${name(ca.barOf)}` : 'data bar against the largest value'),
      ].filter(Boolean);
      out.push({ kind: 'changed', subject: `${name(id)} cells`, detail: detail.join(', ') });
    }
  }

  const groupIds = [...new Set([...Object.keys(b.groups ?? {}), ...Object.keys(a.groups ?? {})])];
  for (const id of groupIds) {
    const before = a.groups?.[id];
    const after = b.groups?.[id];
    if (sameJson(before, after)) continue;
    const names = (cols: string[]) => cols.map(name).join(', ');
    if (!before) {
      out.push({ kind: 'added', subject: `Group “${after!.label}”`, detail: names(after!.columns) });
      continue;
    }
    if (!after) {
      out.push({ kind: 'removed', subject: `Group “${before.label}”`, detail: '' });
      continue;
    }
    const detail = [
      before.label !== after.label ? `renamed “${after.label}”` : '',
      sameJson(before.columns, after.columns) ? '' : `columns ${names(after.columns)}`,
      ...formatChanges(before.format, after.format),
      ...after.columns
        .filter((c) => before.show?.[c] !== after.show?.[c])
        .map((c) => `${name(c)} ${after.show?.[c] ? `shows only while ${after.show[c]}` : 'always shows'}`),
      !!before.keepTogether === !!after.keepTogether ? '' : after.keepTogether ? 'columns kept together' : 'columns can move out',
    ].filter(Boolean);
    out.push({ kind: 'changed', subject: `Group “${before.label}”`, detail: detail.join(', ') });
  }

  const calcIds = [...new Set([...Object.keys(b.calculated ?? {}), ...Object.keys(a.calculated ?? {})])];
  for (const id of calcIds) {
    const before = a.calculated?.[id];
    const after = b.calculated?.[id];
    if (sameJson(before, after)) continue;
    const subject = `Calculated column “${(after ?? before)!.name}”`;
    if (!before) out.push({ kind: 'added', subject, detail: after!.expression });
    else if (!after) out.push({ kind: 'removed', subject, detail: '' });
    else out.push({ kind: 'changed', subject, detail: [before.name !== after.name && `renamed from “${before.name}”`, before.expression !== after.expression && after.expression].filter(Boolean).join(', ') });
  }

  const rulesBefore = new Map((a.rules ?? []).map((r) => [r.id, r]));
  const rulesAfter = new Map((b.rules ?? []).map((r) => [r.id, r]));
  for (const r of b.rules ?? []) {
    const before = rulesBefore.get(r.id);
    if (!before) out.push({ kind: 'added', subject: `Rule “${r.name}”`, detail: r.when });
    else if (!sameJson(before, r)) {
      const detail = [
        before.name !== r.name && `renamed from “${before.name}”`,
        before.when !== r.when && r.when,
        !!before.off !== !!r.off && (r.off ? 'switched off' : 'switched on'),
        ...formatChanges(before.style, r.style),
      ].filter(Boolean);
      out.push({ kind: 'changed', subject: `Rule “${r.name}”`, detail: detail.join(', ') || 'applies elsewhere' });
    }
  }
  for (const r of a.rules ?? []) if (!rulesAfter.has(r.id)) out.push({ kind: 'removed', subject: `Rule “${r.name}”`, detail: '' });
  const order = (rules: readonly { id: string }[] | undefined) => (rules ?? []).map((r) => r.id).filter((id) => rulesBefore.has(id) && rulesAfter.has(id));
  if (!sameJson(order(a.rules), order(b.rules))) out.push({ kind: 'changed', subject: 'Rule order', detail: '' });

  for (const id of ids) {
    const before = a.columns[id]?.editing;
    const after = b.columns[id]?.editing;
    if (sameJson(before, after)) continue;
    const editable = (e: typeof before) => (e?.editable === undefined ? 'as the app set it' : e.editable === true ? 'always' : e.editable === false ? 'never' : `when ${e.editable}`);
    const detail = [
      !sameJson(before?.editable, after?.editable) && `editable ${editable(after)}`,
      !sameJson(before?.editor, after?.editor) && (after?.editor ? `${after.editor.type} editor` : 'the app’s editor'),
      !sameJson(before?.checks, after?.checks) && `${after?.checks?.length ?? 0} ${after?.checks?.length === 1 ? 'check' : 'checks'}`,
    ].filter(Boolean);
    out.push({ kind: 'changed', subject: `${name(id)} editing`, detail: detail.join(', ') });
  }

  const alertsBefore = new Map((a.alerts ?? []).map((x) => [x.id, x]));
  for (const x of b.alerts ?? []) {
    const before = alertsBefore.get(x.id);
    if (!before) out.push({ kind: 'added', subject: `Alert “${x.name}”`, detail: x.when });
    else if (!sameJson(before, x)) {
      const detail = [
        before.name !== x.name && `renamed from “${before.name}”`,
        before.when !== x.when && x.when,
        before.severity !== x.severity && x.severity,
        before.message !== x.message && 'new message',
        !!before.off !== !!x.off && (x.off ? 'switched off' : 'switched on'),
      ].filter(Boolean);
      out.push({ kind: 'changed', subject: `Alert “${x.name}”`, detail: detail.join(', ') || 'settings' });
    }
  }
  const alertsAfter = new Set((b.alerts ?? []).map((x) => x.id));
  for (const x of a.alerts ?? []) if (!alertsAfter.has(x.id)) out.push({ kind: 'removed', subject: `Alert “${x.name}”`, detail: '' });

  for (const name of new Set([...Object.keys(a.options ?? {}), ...Object.keys(b.options ?? {})])) {
    const before = a.options?.[name];
    const after = b.options?.[name];
    if (sameJson(before, after)) continue;
    const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'changed';
    out.push({ kind, subject: `Grid option ${name}`, detail: after === undefined ? '' : JSON.stringify(after) });
  }

  if (!sameJson(a.theme, b.theme)) {
    const detail = [
      a.theme?.density !== b.theme?.density && `${b.theme?.density ?? 'normal'} density`,
      !sameJson(a.theme?.colors, b.theme?.colors) && `${Object.keys(b.theme?.colors ?? {}).length} colors set`,
    ].filter(Boolean);
    out.push({ kind: !a.theme ? 'added' : !b.theme ? 'removed' : 'changed', subject: 'Grid theme', detail: detail.join(', ') });
  }

  for (const id of new Set([...(a.views ?? []), ...(b.views ?? [])].map((v) => v.id))) {
    const before = a.views?.find((v) => v.id === id);
    const after = b.views?.find((v) => v.id === id);
    if (sameJson(before, after)) continue;
    out.push({ kind: !before ? 'added' : !after ? 'removed' : 'changed', subject: `Filter “${(after ?? before)!.name}”`, detail: after?.when ?? '' });
  }

  if (!sameJson(a.link, b.link)) {
    const l = b.link ?? a.link!;
    out.push({ kind: !a.link ? 'added' : !b.link ? 'removed' : 'changed', subject: 'Linked grid', detail: b.link ? `${l.grid}: ${l.match.map((m) => `${m.column} = ${m.from}`).join(', ')}` : '' });
  }
  if (a.alertLimit !== b.alertLimit) {
    out.push({ kind: a.alertLimit === undefined ? 'added' : b.alertLimit === undefined ? 'removed' : 'changed', subject: 'Alert toasts', detail: `at most ${b.alertLimit ?? ALERT_TOAST_LIMIT} every 10 s` });
  }

  if (!sameJson(a.edit, b.edit)) {
    const keys = b.edit?.keys?.length ?? 0;
    const detail = [b.edit?.confirmAbove && `asks above ${b.edit.confirmAbove} cells`, b.edit?.shorthand === false && 'no shorthand', keys && `${keys} key${keys > 1 ? 's' : ''}`].filter(Boolean);
    out.push({ kind: !a.edit ? 'added' : !b.edit ? 'removed' : 'changed', subject: 'Bulk edits', detail: detail.join(', ') });
  }

  for (const id of new Set([...Object.keys(a.templates ?? {}), ...Object.keys(b.templates ?? {})])) {
    const before = a.templates?.[id];
    const after = b.templates?.[id];
    if (sameJson(before, after)) continue;
    const kind = !before ? 'added' : !after ? 'removed' : 'changed';
    out.push({ kind, subject: `Template “${(after ?? before)!.name}”`, detail: after ? describe(after.format) : '' });
  }

  for (const key of LAYOUT_STATE_KEYS) {
    const before = a.state?.[key];
    const after = b.state?.[key];
    if (sameJson(before, after)) continue;
    const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'changed';
    out.push({ kind, subject: LAYOUT_STATE_NAMES[key], detail: '' });
  }
  return out;
}
