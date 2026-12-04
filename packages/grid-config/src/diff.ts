import { sameJson, type ColumnFormat, type TextFormat } from './format';
import { LAYOUT_STATE_KEYS, type Layout, type LayoutStateKey } from './layout';
import { describe, describeKey, type ExplainContext } from './ops';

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
    if (!sameJson(before?.cells, after?.cells)) {
      out.push({ kind: 'changed', subject: `${name(id)} cell parts`, detail: (after?.cells?.parts ?? ['value']).join(', ') });
    }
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
