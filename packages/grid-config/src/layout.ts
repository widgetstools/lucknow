import { z } from 'zod';

import { columnFormatSchema, textFormatSchema, type ColumnFormat, type TextFormat } from './format';

export const LAYOUT_SCHEMA_VERSION = 1;

/**
 * The parts of AG Grid's own state a layout keeps: how columns are arranged, sorted, filtered and
 * grouped. Scroll position, focus and selection belong to the moment, not the layout.
 */
export const LAYOUT_STATE_KEYS = [
  'columnOrder',
  'columnSizing',
  'columnPinning',
  'columnVisibility',
  'columnGroup',
  'sort',
  'filter',
  'rowGroup',
  'pivot',
  'aggregation',
] as const;

export type LayoutStateKey = (typeof LAYOUT_STATE_KEYS)[number];

/** AG Grid state for the keys above, as `api.getState()` returns it. Plain JSON. */
export type LayoutGridState = { [K in LayoutStateKey]?: unknown };

/** Parts of a column header, left to right. Parts left out are not shown. */
export type HeaderPart = 'label' | 'sort' | 'filter' | 'menu';
export const HEADER_PARTS: readonly HeaderPart[] = ['label', 'sort', 'filter', 'menu'];

/** Icons a header can carry next to its label. */
export const HEADER_ICONS = ['dollar', 'percent', 'hash', 'clock', 'flag', 'star', 'alert', 'trendUp', 'trendDown', 'lock'] as const;
export type HeaderIcon = (typeof HEADER_ICONS)[number];

/** What a header says and shows. Its look (font, colors) is `format.header`. */
export interface HeaderSettings {
  /** Replaces the column's header text. */
  label?: string;
  tooltip?: string;
  icon?: { name: HeaderIcon; position: 'before' | 'after' };
  /** Which parts show, in order. Unset: the grid's default. */
  parts?: HeaderPart[];
}

/** Parts of a cell, left to right. `value` is always there. */
export type CellPart = 'change' | 'value' | 'bar' | 'badge';
export const CELL_PARTS: readonly CellPart[] = ['change', 'value', 'bar', 'badge'];

export interface CellSettings {
  /** Which parts show, in order: a change arrow, the value, a data bar, a badge around the value. */
  parts?: CellPart[];
}

/** Everything a layout says about one column. Later phases add editing and more. */
export interface ColumnLayout {
  format?: ColumnFormat;
  header?: HeaderSettings;
  cells?: CellSettings;
}

/**
 * A column group made in the studio: a header over some top-level columns. Membership only: the
 * children keep the grid's current order, so grouping never moves columns apart or resets them.
 */
export interface GroupLayout {
  label: string;
  /** Member column ids. A column belongs to one group at most. */
  columns: string[];
  /** The group header's look: the same fields as a column header. */
  format?: TextFormat;
  /** Children stay side by side: none can be dragged out of the group. */
  keepTogether?: boolean;
  /** Children hidden while the group is closed. Set, the group gets an open/close button. */
  whenClosed?: string[];
}

/**
 * Every customization of one grid, as plain JSON. Layouts are immutable: operations return a new
 * layout that shares every unchanged part with the old one, so "did column X change?" is an
 * identity check.
 */
export interface Layout {
  schemaVersion: typeof LAYOUT_SCHEMA_VERSION;
  /** Per-column settings, keyed by column id. Columns with no settings have no entry. */
  columns: Readonly<Record<string, ColumnLayout>>;
  /** Column groups, keyed by group id, in the order they were made. */
  groups?: Readonly<Record<string, GroupLayout>>;
  /** Column arrangement, sort, filters and grouping, captured when the layout is saved. */
  state?: LayoutGridState;
}

export const colIdSchema = z.string().min(1).max(200);

const headerShape = {
  label: z.string().min(1).max(100),
  tooltip: z.string().min(1).max(300),
  icon: z.strictObject({ name: z.enum(HEADER_ICONS), position: z.enum(['before', 'after']) }),
  parts: z
    .array(z.enum(['label', 'sort', 'filter', 'menu']))
    .max(4)
    .refine((p) => new Set(p).size === p.length, 'Each part once'),
};
export const headerSettingsSchema: z.ZodType<HeaderSettings> = z.strictObject(headerShape).partial();
/** Changes to header settings: a value sets the key, `null` removes it. */
export type HeaderPatch = { [K in keyof HeaderSettings]?: HeaderSettings[K] | null };
export const headerPatchSchema: z.ZodType<HeaderPatch> = z.strictObject(
  Object.fromEntries(Object.entries(headerShape).map(([k, v]) => [k, (v as z.ZodType).nullable().optional()])),
) as z.ZodType<HeaderPatch>;

export const cellPartsSchema = z
  .array(z.enum(['change', 'value', 'bar', 'badge']))
  .min(1)
  .max(4)
  .refine((p) => p.includes('value') && new Set(p).size === p.length, 'Parts must include the value, each once');

export const columnLayoutSchema: z.ZodType<ColumnLayout> = z.strictObject({
  format: columnFormatSchema.optional(),
  header: headerSettingsSchema.optional(),
  cells: z.strictObject({ parts: cellPartsSchema.optional() }).optional(),
});

export const groupIdSchema = z.string().regex(/^[\w-]{1,64}$/, 'Letters, digits, - and _ only');
const groupColumnsSchema = z.array(colIdSchema).min(1).max(1000).refine((c) => new Set(c).size === c.length, 'Each column once');

export const groupLayoutSchema: z.ZodType<GroupLayout> = z.strictObject({
  label: z.string().min(1).max(100),
  columns: groupColumnsSchema,
  format: textFormatSchema.optional(),
  keepTogether: z.literal(true).optional(),
  whenClosed: groupColumnsSchema.optional(),
});

export const layoutSchema: z.ZodType<Layout> = z.strictObject({
  schemaVersion: z.literal(LAYOUT_SCHEMA_VERSION),
  columns: z.record(colIdSchema, columnLayoutSchema),
  groups: z.record(groupIdSchema, groupLayoutSchema).optional(),
  state: z
    .strictObject(Object.fromEntries(LAYOUT_STATE_KEYS.map((k) => [k, z.json().optional()])) as Record<LayoutStateKey, z.ZodOptional<z.ZodJSONSchema>>)
    .optional(),
}) as z.ZodType<Layout>;

/** The layout keys of a full AG Grid state, as plain JSON, ready to save in a layout. */
export function pickLayoutState(state: Record<string, unknown>): LayoutGridState {
  const out: Record<string, unknown> = {};
  for (const key of LAYOUT_STATE_KEYS) if (state[key] !== undefined) out[key] = state[key];
  // Round-trip through JSON: AG Grid leaves `undefined` in its state, which plain JSON has no room for.
  return JSON.parse(JSON.stringify(out)) as LayoutGridState;
}

export const emptyLayout = (): Layout => ({ schemaVersion: LAYOUT_SCHEMA_VERSION, columns: {} });

/**
 * Checks a layout from outside the app (a file, an MCP client, the assistant) and returns it typed.
 * Throws a `ZodError` that says what is wrong and where.
 */
export function parseLayout(input: unknown): Layout {
  return layoutSchema.parse(input);
}

/** The ids of columns whose settings differ between two layouts, by identity. */
export function changedColumns(prev: Layout, next: Layout): string[] {
  if (prev.columns === next.columns) return [];
  const ids = new Set([...Object.keys(prev.columns), ...Object.keys(next.columns)]);
  return [...ids].filter((id) => prev.columns[id] !== next.columns[id]);
}

/** The layout with one column's settings replaced; the same layout when nothing changes. */
export function withColumn(layout: Layout, colId: string, column: ColumnLayout | undefined): Layout {
  const current = layout.columns[colId];
  const empty = !column || Object.values(column).every((v) => v === undefined);
  if (empty) {
    if (!current) return layout;
    const { [colId]: _removed, ...rest } = layout.columns;
    return { ...layout, columns: rest };
  }
  return { ...layout, columns: { ...layout.columns, [colId]: column } };
}

/**
 * The layout with one group replaced; the same layout when nothing changes. Removing a group, or
 * its last column, drops it; the `groups` key goes when the last group does.
 */
export function withGroup(layout: Layout, id: string, group: GroupLayout | undefined): Layout {
  const groups = { ...layout.groups };
  if (!group || !group.columns.length) {
    if (!layout.groups?.[id]) return layout;
    delete groups[id];
  } else {
    groups[id] = group;
  }
  const { groups: _old, ...rest } = layout;
  return Object.keys(groups).length ? { ...rest, groups } : rest;
}

/** The id of the group a column belongs to, if any. */
export function groupOf(layout: Layout, colId: string): string | undefined {
  return Object.entries(layout.groups ?? {}).find(([, g]) => g.columns.includes(colId))?.[0];
}
