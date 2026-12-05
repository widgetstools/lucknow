import { z } from 'zod';

import { parse } from './expr/syntax';
import { migrateLayout } from './migrations';
import { EDIT_OPS, type EditOp } from './edits';
import { optionIssue } from './options/check';
import { columnFormatSchema, cssColor, textFormatSchema, valueFormatSchema, type ColumnFormat, type TextFormat, type ValueFormat } from './format';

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

/**
 * Parts of a cell, left to right. `value` is always there; `pill` shows it as a colored pill
 * instead, `heat` tints the whole cell by the value's size, `spark` draws its recent values.
 */
export type CellPart = 'change' | 'value' | 'bar' | 'badge' | 'pill' | 'heat' | 'spark';
export const CELL_PARTS: readonly CellPart[] = ['change', 'value', 'bar', 'badge', 'pill', 'heat', 'spark'];

/** How a changed cell flashes: in one color, or green when the value went up and red when down. */
export type CellFlash = 'change' | 'tick';

export interface CellSettings {
  /** Which parts show, in order: a change arrow, the value, a data bar, a badge around the value… */
  parts?: CellPart[];
  flash?: CellFlash;
  /** Pill colors by value (BUY → green). Values not listed get a neutral pill. */
  pills?: Readonly<Record<string, string>>;
  /** The data bar's full length: this column's value in the same row (Filled against Qty). Unset: the column's largest value. */
  barOf?: string;
}

/** The editor a cell opens with. Number, date and select take their limits or choices. */
export type EditorType = 'text' | 'number' | 'date' | 'select' | 'checkbox';
export const EDITOR_TYPES: readonly EditorType[] = ['text', 'number', 'date', 'select', 'checkbox'];

export interface EditorSettings {
  type: EditorType;
  /** Number: the lowest and highest value, and the step of the arrow keys. */
  min?: number;
  max?: number;
  step?: number;
  /** Select: the choices. */
  values?: string[];
  /** Text: the most characters. */
  maxLength?: number;
}

/**
 * A check on a new value: `when` describes a bad value, reading the column as it would be after
 * the edit ([Price] <= 0). Block keeps the editor open with the message; warn lets it through and
 * says so.
 */
export interface EditCheck {
  id: string;
  when: string;
  action: 'block' | 'warn';
  message: string;
}

export interface EditingSettings {
  /** Who can edit: false never, true always, or an expression for the rows that can be. */
  editable?: boolean | string;
  editor?: EditorSettings;
  checks?: EditCheck[];
}

/** Everything a layout says about one column. */
export interface ColumnLayout {
  /** Templates under the column's own format, in order: a later one wins where two set the same thing. */
  templates?: string[];
  format?: ColumnFormat;
  header?: HeaderSettings;
  cells?: CellSettings;
  editing?: EditingSettings;
}

export type AlertSeverity = 'info' | 'warning' | 'critical';

/**
 * Something to watch. A row alert checks the rows each batch changed and fires for a row when its
 * condition turns true; a book alert checks aggregates after each batch and fires when it turns
 * true. Then it shows a toast with the message (`{Symbol}` and `{PCT_CHANGE([Price]):+0.0%}`
 * fill in), may flash the row, and calls the app's `onAlert`. It stays quiet for `quietMs` after
 * firing, per row for row alerts.
 */
export interface Alert {
  id: string;
  name: string;
  scope: 'row' | 'book';
  when: string;
  severity: AlertSeverity;
  message: string;
  flash?: true;
  /** Default 30 s. */
  quietMs?: number;
  off?: true;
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
  /**
   * When a member shows: only while the group is open, or only while it is closed (a summary, say).
   * Members not listed always show. Any entry gives the group an open/close button; at least one
   * member shows in each state.
   */
  show?: Readonly<Record<string, GroupShow>>;
}

/** When a grouped column shows: always, only while its group is open, or only while it is closed. */
export type GroupShow = 'open' | 'closed';
export const GROUP_SHOWS = ['always', 'open', 'closed'] as const;

/**
 * A column computed from others by an expression. It sorts, filters, groups and formats like any
 * column: its look lives in `columns[id]` as for the rest.
 */
export interface CalculatedColumn {
  /** Header name, and the name other expressions use: [Book share]. */
  name: string;
  expression: string;
  /** Placed after this column when first added; the user can move it after. */
  after?: string;
}

/**
 * What a rule does: style matching cells of some columns, whole rows or headers; leave matching rows
 * out (hidden while the condition holds); or delete rows from the grid when they start to match.
 */
export type RuleTarget = 'cells' | 'row' | 'header' | 'exclude' | 'delete';
export const RULE_TARGETS: readonly RuleTarget[] = ['cells', 'row', 'header', 'exclude', 'delete'];

/** A saved filter, shown as a pill with its live count: one click shows only the rows it matches. */
export interface View {
  id: string;
  name: string;
  /** A condition on the row: [Status] = "NEW" OR [Status] = "PARTIALLY_FILLED". */
  when: string;
  /** The pill's color. */
  color?: string;
}

/**
 * Follows the focused row of another grid on the page: this grid shows only the rows whose columns
 * equal that row's (`orderId` = the order's `orderId`), so clicking an order shows its fills.
 */
export interface RowLink {
  /** The other grid's `gridId`. */
  grid: string;
  /** This grid's `column` must equal the other grid's `from` column, on every line. */
  match: readonly { column: string; from: string }[];
  /** Before a row is picked there: every row (the default) or none. */
  empty?: 'all' | 'none';
}

/** How alert toasts reach people: at most `limit` every 10 seconds (default 5); the rest are summed up in one. */
export const ALERT_TOAST_LIMIT = 5;
export const ALERT_TOAST_WINDOW_MS = 10_000;

/**
 * A conditional style. Rules are checked top to bottom: an earlier rule's style wins where two
 * match, and `stop` keeps later rules off whatever this one matches.
 */
export interface Rule {
  id: string;
  name: string;
  target: RuleTarget;
  /** The columns styled, for cells and header rules. */
  columns?: string[];
  /** A condition: [Notional] >= 1000000 AND [Side] = "SELL". Header rules can't read a row. */
  when: string;
  style: TextFormat;
  /** Switched off: kept, not applied. */
  off?: true;
  stop?: true;
  /** Flash the styled cells when a row starts to match. */
  flash?: true;
  /** A colored corner on the styled cells (the first cell of a row), to draw the eye without restyling. */
  mark?: string;
  /** How the matched cells write their numbers, over the column's own format (cells rules only). */
  format?: ValueFormat;
}

/** A saved column format, applied to columns by id and stacked under their own format. */
export interface FormatTemplateDef {
  name: string;
  format: ColumnFormat;
}

/** Grid colors a layout can set, each with a light and a dark value. */
export const THEME_COLORS = ['tickUp', 'tickDown', 'flash', 'rowHover', 'selection', 'rangeFill', 'rangeBorder', 'zebra', 'pinnedRow', 'header', 'gridLines', 'columnHover'] as const;
export type ThemeColor = (typeof THEME_COLORS)[number];
export interface ColorPair {
  light?: string;
  dark?: string;
}

/** How tight the grid is: row and header heights and the cell font size move together. */
export type Density = 'compact' | 'comfortable';

/** The grid's look beyond columns and rules. Unset: the design system's theme. */
export interface ThemeSettings {
  density?: Density;
  colors?: Readonly<Partial<Record<ThemeColor, ColorPair>>>;
}

/**
 * A key that edits the selected cells (or the focused one) while the grid has focus: + and − nudge
 * a price or quantity, a letter applies a bound operation (H → × 100). Only on the columns listed
 * (else every number column) and the rows `when` matches. A new layout has none, so a stray key
 * never edits a cell.
 */
export interface EditKey {
  id: string;
  /** `+`, `-`, or a letter A–Z. */
  key: string;
  op: EditOp;
  value: number;
  columns?: string[];
  when?: string;
  off?: true;
}

/** Bulk edits: how many cells a change may touch before it asks, k/M/B shorthand, and keys. */
export interface EditSettings {
  /** Above this many cells, a change shows its preview and asks first. Default 50. */
  confirmAbove?: number;
  /** `false` reads 1.5k as text, not 1,500. */
  shorthand?: false;
  keys?: readonly EditKey[];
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
  /** Calculated columns, keyed by their column id. */
  calculated?: Readonly<Record<string, CalculatedColumn>>;
  /** Conditional styles, in the order they are checked. */
  rules?: readonly Rule[];
  /** Row and book alerts. */
  alerts?: readonly Alert[];
  /** AG Grid options, by name, as plain JSON (an expression for expression options such as getRowHeight). */
  options?: Readonly<Record<string, OptionValue>>;
  theme?: ThemeSettings;
  /** Saved format templates, by id. Built-in templates (`price`, `pnl`, …) need no entry. */
  templates?: Readonly<Record<string, FormatTemplateDef>>;
  edit?: EditSettings;
  /** Saved filters, as pills, in order. */
  views?: readonly View[];
  /** Follows a row picked in another grid. */
  link?: RowLink;
  /** At most this many alert toasts every 10 seconds; the rest are summed up in one toast. */
  alertLimit?: number;
  /** Column arrangement, sort, filters and grouping, captured when the layout is saved. */
  state?: LayoutGridState;
}

export const colIdSchema = z.string().min(1).max(200);

/** A grid option's value in a layout. */
export type OptionValue = string | number | boolean | null | OptionValue[] | { [key: string]: OptionValue };
/** Grid options a layout sets, each checked against the catalogue's kinds. */
export const optionsSchema = z.record(z.string().regex(/^[a-z]\w*$/).max(100), z.json()).superRefine((options, ctx) => {
  if (Object.keys(options).length > 400) ctx.addIssue({ code: 'custom', message: 'At most 400 options' });
  for (const [name, value] of Object.entries(options)) {
    const issue = optionIssue(name, value);
    if (issue) ctx.addIssue({ code: 'custom', path: [name], message: issue });
  }
}) as unknown as z.ZodType<Record<string, OptionValue>>;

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
  .array(z.enum(CELL_PARTS as unknown as [CellPart, ...CellPart[]]))
  .min(1)
  .max(CELL_PARTS.length)
  .refine((p) => (p.includes('value') || p.includes('pill')) && new Set(p).size === p.length, 'Parts must include the value or a pill, each once');

export const pillsSchema = z
  .record(z.string().min(1).max(100), cssColor)
  .refine((p) => Object.keys(p).length <= 50, 'At most 50 pill colors');

export const cellSettingsSchema: z.ZodType<CellSettings> = z.strictObject({
  parts: cellPartsSchema.optional(),
  flash: z.enum(['change', 'tick']).optional(),
  pills: pillsSchema.optional(),
  barOf: colIdSchema.optional(),
});

export const colorPairSchema: z.ZodType<ColorPair> = z.strictObject({ light: cssColor.optional(), dark: cssColor.optional() });
export const themeSettingsSchema: z.ZodType<ThemeSettings> = z.strictObject({
  density: z.enum(['compact', 'comfortable']).optional(),
  colors: z.partialRecord(z.enum(THEME_COLORS), colorPairSchema).optional(),
});


export const groupIdSchema = z.string().regex(/^[\w-]{1,64}$/, 'Letters, digits, - and _ only');
const groupColumnsSchema = z.array(colIdSchema).min(1).max(1000).refine((c) => new Set(c).size === c.length, 'Each column once');

export const groupLayoutSchema: z.ZodType<GroupLayout> = z.preprocess(
  // Layouts saved before `show` listed the columns hidden while closed as `whenClosed`.
  (v) => {
    if (!v || typeof v !== 'object' || !('whenClosed' in v)) return v;
    const { whenClosed, ...rest } = v as { whenClosed?: unknown };
    return Array.isArray(whenClosed) ? { ...rest, show: Object.fromEntries(whenClosed.map((c) => [c, 'open'])) } : v;
  },
  z.strictObject({
    label: z.string().min(1).max(100),
    columns: groupColumnsSchema,
    format: textFormatSchema.optional(),
    keepTogether: z.literal(true).optional(),
    show: z.record(colIdSchema, z.enum(['open', 'closed'])).optional(),
  }),
) as z.ZodType<GroupLayout>;

/** An expression that parses; types are checked against the grid's columns where it runs. */
export const expressionSchema = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .superRefine((src, ctx) => {
    try {
      parse(src);
    } catch (e) {
      ctx.addIssue({ code: 'custom', message: e instanceof Error ? e.message : 'Not an expression' });
    }
  });

export const editorSettingsSchema: z.ZodType<EditorSettings> = z
  .strictObject({
    type: z.enum(['text', 'number', 'date', 'select', 'checkbox']),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    step: z.number().positive().finite().optional(),
    values: z.array(z.string().max(200)).min(1).max(500).optional(),
    maxLength: z.number().int().min(1).max(100_000).optional(),
  })
  .refine((e) => e.min === undefined || e.max === undefined || e.min <= e.max, 'The lowest value is above the highest');

export const editCheckSchema: z.ZodType<EditCheck> = z.strictObject({
  id: z.string().regex(/^[\w-]{1,64}$/),
  when: expressionSchema,
  action: z.enum(['block', 'warn']),
  message: z.string().trim().min(1).max(300),
});

export const editKeySchema: z.ZodType<EditKey> = z.strictObject({
  id: z.string().regex(/^[\w-]{1,64}$/),
  key: z.string().regex(/^[+\-A-Z]$/, 'A key is +, - or a capital letter'),
  op: z.enum(EDIT_OPS as [EditOp, ...EditOp[]]),
  value: z.number().finite(),
  columns: z.array(colIdSchema).min(1).max(1000).optional(),
  when: expressionSchema.optional(),
  off: z.literal(true).optional(),
});

export const editSettingsSchema: z.ZodType<EditSettings> = z.strictObject({
  confirmAbove: z.number().int().min(1).max(1_000_000).optional(),
  shorthand: z.literal(false).optional(),
  keys: z
    .array(editKeySchema)
    .max(50)
    .refine((k) => new Set(k.map((x) => x.id)).size === k.length, 'Each key id once')
    .optional(),
});

export const viewSchema: z.ZodType<View> = z.strictObject({
  id: z.string().regex(/^[\w-]{1,64}$/),
  name: z.string().trim().min(1).max(60),
  when: expressionSchema,
  color: cssColor.optional(),
});

export const rowLinkSchema: z.ZodType<RowLink> = z.strictObject({
  grid: z.string().min(1).max(200),
  match: z
    .array(z.strictObject({ column: colIdSchema, from: colIdSchema }))
    .min(1)
    .max(10),
  empty: z.enum(['all', 'none']).optional(),
});

export const editingSettingsSchema: z.ZodType<EditingSettings> = z.strictObject({
  editable: z.union([z.boolean(), expressionSchema]).optional(),
  editor: editorSettingsSchema.optional(),
  checks: z
    .array(editCheckSchema)
    .max(50)
    .refine((c) => new Set(c.map((x) => x.id)).size === c.length, 'Each check id once')
    .optional(),
});

export const templateIdSchema = z.string().regex(/^[\w-]{1,64}$/);

export const formatTemplateSchema: z.ZodType<FormatTemplateDef> = z.strictObject({ name: z.string().trim().min(1).max(100), format: columnFormatSchema });

export const columnLayoutSchema: z.ZodType<ColumnLayout> = z.strictObject({
  templates: z
    .array(templateIdSchema)
    .min(1)
    .max(10)
    .refine((t) => new Set(t).size === t.length, 'Each template once')
    .optional(),
  format: columnFormatSchema.optional(),
  header: headerSettingsSchema.optional(),
  cells: cellSettingsSchema.optional(),
  editing: editingSettingsSchema.optional(),
});

export const alertSchema: z.ZodType<Alert> = z.strictObject({
  id: z.string().regex(/^[\w-]{1,64}$/),
  name: z.string().trim().min(1).max(100),
  scope: z.enum(['row', 'book']),
  when: expressionSchema,
  severity: z.enum(['info', 'warning', 'critical']),
  message: z.string().trim().min(1).max(500),
  flash: z.literal(true).optional(),
  quietMs: z.number().int().min(0).max(86_400_000).optional(),
  off: z.literal(true).optional(),
});

export const calculatedColumnSchema: z.ZodType<CalculatedColumn> = z.strictObject({
  name: z.string().trim().min(1).max(100),
  expression: expressionSchema,
  after: colIdSchema.optional(),
});

export const ruleSchema: z.ZodType<Rule> = z.strictObject({
  id: groupIdSchema,
  name: z.string().trim().min(1).max(100),
  target: z.enum(RULE_TARGETS as [RuleTarget, ...RuleTarget[]]),
  columns: z.array(colIdSchema).max(1000).optional(),
  when: expressionSchema,
  style: textFormatSchema,
  off: z.literal(true).optional(),
  stop: z.literal(true).optional(),
  flash: z.literal(true).optional(),
  mark: cssColor.optional(),
  format: valueFormatSchema.optional(),
});

export const layoutSchema: z.ZodType<Layout> = z.strictObject({
  schemaVersion: z.literal(LAYOUT_SCHEMA_VERSION),
  columns: z.record(colIdSchema, columnLayoutSchema),
  groups: z.record(groupIdSchema, groupLayoutSchema).optional(),
  calculated: z.record(groupIdSchema, calculatedColumnSchema).optional(),
  rules: z
    .array(ruleSchema)
    .max(500)
    .refine((r) => new Set(r.map((x) => x.id)).size === r.length, 'Each rule id once')
    .optional(),
  alerts: z
    .array(alertSchema)
    .max(200)
    .refine((a) => new Set(a.map((x) => x.id)).size === a.length, 'Each alert id once')
    .optional(),
  options: optionsSchema.optional(),
  theme: themeSettingsSchema.optional(),
  templates: z
    .record(templateIdSchema, formatTemplateSchema)
    .refine((t) => Object.keys(t).length <= 200, 'At most 200 templates')
    .optional(),
  edit: editSettingsSchema.optional(),
  views: z
    .array(viewSchema)
    .max(50)
    .refine((v) => new Set(v.map((x) => x.id)).size === v.length, 'Each view id once')
    .optional(),
  link: rowLinkSchema.optional(),
  alertLimit: z.number().int().min(1).max(50).optional(),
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
 * Checks a layout from outside the app (storage, a file, an MCP client, the assistant) and returns
 * it typed, after bringing an older one up to the current schema (`migrateLayout`). Throws a
 * `ZodError` that says what is wrong and where, or a `LayoutVersionError` for a newer layout.
 */
export function parseLayout(input: unknown): Layout {
  return layoutSchema.parse(migrateLayout(input));
}

/** The ids of columns whose settings differ between two layouts, by identity. */
export function changedColumns(prev: Layout, next: Layout): string[] {
  const out = new Set<string>();
  if (prev.columns !== next.columns) {
    for (const id of new Set([...Object.keys(prev.columns), ...Object.keys(next.columns)])) if (prev.columns[id] !== next.columns[id]) out.add(id);
  }
  // A changed template changes every column that uses it.
  if (prev.templates !== next.templates) {
    const changed = new Set([...Object.keys(prev.templates ?? {}), ...Object.keys(next.templates ?? {})].filter((t) => prev.templates?.[t] !== next.templates?.[t]));
    for (const [id, c] of Object.entries(next.columns)) if (c.templates?.some((t) => changed.has(t))) out.add(id);
  }
  return [...out];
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

/** The first free `group-N` id, with its `Group N` label, for a new group. */
export function nextGroup(layout: Layout): { id: string; label: string } {
  let n = Object.keys(layout.groups ?? {}).length + 1;
  while (layout.groups?.[`group-${n}`]) n++;
  return { id: `group-${n}`, label: `Group ${n}` };
}

/** The id of the group a column belongs to, if any. */
export function groupOf(layout: Layout, colId: string): string | undefined {
  return Object.entries(layout.groups ?? {}).find(([, g]) => g.columns.includes(colId))?.[0];
}
