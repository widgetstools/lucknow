import type { ColDef, ColGroupDef, Column, GridApi } from 'ag-grid-community';
import { groupOf, nextGroup, type GroupLayout, type GroupShow, type Layout, type LayoutController } from '@widgetstools/grid-config';

import { headerClassesOf, headerStyleOf } from './format';

type Def<TData> = ColDef<TData> | ColGroupDef<TData>;

/** Group ids the layout makes start with this, so they never clash with the app's own groups. */
export const GROUP_ID_PREFIX = 'wt-group:';

const isGroup = <TData,>(d: Def<TData>): d is ColGroupDef<TData> => 'children' in d && Array.isArray(d.children);
const isOurs = <TData,>(d: Def<TData>): d is ColGroupDef<TData> => isGroup(d) && !!d.groupId?.startsWith(GROUP_ID_PREFIX);
const idOf = <TData,>(d: Def<TData>) => (isGroup(d) ? undefined : (d.colId ?? d.field));

/** A child as it should be: shown only while the group is open, only while closed, or always. */
function child<TData>(d: ColDef<TData>, show: GroupShow | undefined): ColDef<TData> {
  if (d.columnGroupShow === show) return d;
  if (show) return { ...d, columnGroupShow: show };
  const { columnGroupShow: _show, ...rest } = d;
  return rest;
}

function groupDef<TData>(id: string, g: GroupLayout): ColGroupDef<TData> {
  const def: ColGroupDef<TData> = {
    groupId: GROUP_ID_PREFIX + id,
    headerName: g.label,
    children: [],
    openByDefault: true,
    // Every style key, blank when unset: the grid never removes an inline style.
    headerStyle: headerStyleOf(g.format),
    headerClass: headerClassesOf(g.format),
  };
  if (g.keepTogether) def.marryChildren = true;
  return def;
}

/**
 * Wraps top-level columns in the layout's groups. Built from the grid's current definitions, which
 * come in display order and carry each column's width, sort, pinning and visibility, so grouping
 * keeps all of it: a group takes the place of its first member, its members follow in their current
 * order. The layout's earlier groups are unwrapped first; the app's own groups are left alone.
 * Returns the same list when nothing changes.
 */
export function groupDefs<TData>(list: Def<TData>[], groups: Layout['groups']): Def<TData>[] {
  const flat: Def<TData>[] = [];
  for (const d of list) {
    if (isOurs(d)) flat.push(...d.children.map((c) => (isGroup(c) ? c : child(c, undefined))));
    else flat.push(d);
  }

  const owner = new Map<string, string>();
  for (const [id, g] of Object.entries(groups ?? {})) for (const c of g.columns) owner.set(c, id);

  const out: Def<TData>[] = [];
  const made = new Map<string, ColGroupDef<TData>>();
  for (const d of flat) {
    const colId = idOf(d);
    const id = colId && owner.get(colId);
    if (!id) {
      out.push(d);
      continue;
    }
    const g = groups![id]!;
    let def = made.get(id);
    if (!def) {
      def = groupDef(id, g);
      made.set(id, def);
      out.push(def);
    }
    def.children.push(child(d as ColDef<TData>, g.show?.[colId]));
  }
  return same(out, list) ? list : out;
}

/** Value equality: plain objects and arrays by content, the rest (functions, components) by identity. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * The columns the toolbars and the column menu act on: those of the selected cell ranges, in
 * display order, or else the column of the focused cell. Columns no longer in the grid don't count.
 */
export function selectedColumns(api: GridApi): Column[] {
  const ranged = new Set<Column>();
  for (const range of api.getCellRanges() ?? []) range.columns.forEach((c) => ranged.add(c));
  if (ranged.size) {
    return api.getAllDisplayedColumns().filter((c) => ranged.has(c));
  }
  const focused = api.getFocusedCell()?.column ?? null;
  return focused && api.getColumn(focused.getColId()) ? [focused] : [];
}

/** Whether the columns can be grouped: two or more, not already exactly one group. */
export function canGroup(layout: Layout, colIds: readonly string[]): boolean {
  if (colIds.length < 2) return false;
  const g = groupOf(layout, colIds[0]!);
  return !g || layout.groups![g]!.columns.length !== colIds.length || !colIds.every((id) => groupOf(layout, id) === g);
}

/** Groups columns under a new header (`Group N`) and returns its id. */
export function groupColumns(layout: LayoutController, colIds: readonly string[]): string {
  const { id, label } = nextGroup(layout.layout);
  layout.apply({ op: 'group.create', group: id, label, columns: [...colIds] });
  return id;
}
