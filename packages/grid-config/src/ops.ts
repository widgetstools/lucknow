import { z } from 'zod';

import { describeEdit } from './edits';
import {
  compactFormat,
  formatPatchSchema,
  columnFormatSchema,
  sameJson,
  textPatchSchema,
  type ColumnFormat,
  type FormatPatch,
  type TextFormat,
  type TextPatch,
} from './format';
import {
  cellPartsSchema,
  colorPairSchema,
  pillsSchema,
  THEME_COLORS,
  type CellSettings,
  type ThemeSettings,
  colIdSchema,
  columnLayoutSchema,
  GROUP_SHOWS,
  expressionSchema,
  groupIdSchema,
  templateIdSchema,
  ruleSchema,
  alertSchema,
  editCheckSchema,
  editKeySchema,
  viewSchema,
  rowLinkSchema,
  RULE_TARGETS,
  type RuleTarget,
  type View,
  editorSettingsSchema,
  type EditSettings,
  type Alert,
  type CalculatedColumn,
  type EditCheck,
  type EditingSettings,
  type Rule,
  headerPatchSchema,
  withColumn,
  withGroup,
  type GroupLayout,
  type CellPart,
  type ColumnLayout,
  type HeaderPatch,
  type HeaderSettings,
  type Layout,
  type OptionValue,
} from './layout';
import { optionIssue } from './options/check';
import { TEMPLATES } from './presets';
import { findTemplate } from './templates';
import { cssColor, valueFormatPatchSchema, type ValueFormat } from './format';

/** What `explain()` may ask about the grid: display names of columns and groups. */
export interface ExplainContext {
  columnName?: (colId: string) => string | undefined;
  groupName?: (groupId: string) => string | undefined;
  ruleName?: (ruleId: string) => string | undefined;
  calcName?: (calcId: string) => string | undefined;
  alertName?: (alertId: string) => string | undefined;
  templateName?: (templateId: string) => string | undefined;
  viewName?: (viewId: string) => string | undefined;
}

/**
 * One kind of change to a layout. `schema` checks an operation from any source (the toolbar, a
 * file, an MCP client, the assistant) and doubles as its JSON Schema; `apply` is pure and returns
 * the same layout when nothing changes; `explain` says what it does in plain words.
 */
export interface OpDefinition<T extends string = string, O extends { op: T } = { op: T }> {
  type: T;
  schema: z.ZodType<O>;
  apply(layout: Layout, op: O): Layout;
  explain(op: O, ctx: ExplainContext): string;
}

export function defineOp<T extends string, S extends z.ZodRawShape>(
  type: T,
  shape: S,
  impl: {
    apply(layout: Layout, op: z.output<z.ZodObject<{ op: z.ZodLiteral<T> } & S>>): Layout;
    explain(op: z.output<z.ZodObject<{ op: z.ZodLiteral<T> } & S>>, ctx: ExplainContext): string;
  },
) {
  const schema = z.strictObject({ op: z.literal(type), ...shape });
  return { type, schema, ...impl } as {
    type: T;
    schema: typeof schema;
    apply: typeof impl.apply;
    explain: typeof impl.explain;
  };
}

/* ───────────── Explaining formats in words ───────────── */

/** `var(--positive, #16a34a)` → "positive"; `color-mix(in oklab, var(--primary, …) 22%, …)` → "primary tint". */
export function colorName(value: string): string {
  const token = /var\(--([\w-]+)/.exec(value)?.[1]?.replace(/-/g, ' ');
  if (!token) return value;
  return value.startsWith('color-mix') ? `${token} tint` : token;
}

const NUMBER_STYLE_NAMES: Record<string, string> = {
  number: 'number',
  currency: 'currency',
  percent: 'percent',
  bps: 'basis points',
  scientific: 'scientific',
  tick32: 'bond 32nds',
  tick128: 'bond 32nds and quarters',
  tick256: 'bond 32nds and eighths',
  accounting: 'accounting',
  duration: 'duration',
};

export function describeKey(key: string, value: unknown): string {
  const off = value === null || value === false || value === undefined;
  switch (key) {
    case 'bold':
    case 'italic':
    case 'underline':
      return off ? `not ${key === 'bold' ? 'bold' : key === 'italic' ? 'italic' : 'underlined'}` : key === 'underline' ? 'underlined' : key;
    case 'align':
      return off ? 'default alignment' : `aligned ${value}`;
    case 'fontSize':
      return off ? 'default text size' : `${value}px text`;
    case 'color':
      return off ? 'default text color' : `${colorName(String(value))} text`;
    case 'background':
      return off ? 'no fill' : `${colorName(String(value))} fill`;
    case 'border':
      if (off) return 'no border';
      if (value === 'all') return 'border on all sides';
      return `${Array.isArray(value) ? listWords(value as string[]) : value} border`;
    case 'borderWidth':
      return off ? 'default border width' : `${value}px border`;
    case 'borderStyle':
      return off ? 'solid border' : `${value} border`;
    case 'borderColor':
      return off ? 'default border color' : `${colorName(String(value))} border`;
    case 'fontFamily':
      return off ? 'default font' : value === 'mono' ? 'monospaced font' : 'sans-serif font';
    case 'weight':
      return off ? 'regular weight' : value === 600 ? 'semibold' : 'medium weight';
    case 'textCase':
      return off ? 'text as written' : value === 'upper' ? 'uppercase' : value === 'lower' ? 'lowercase' : 'capitalized';
    case 'scale':
      return off ? 'no scaling' : `in ${{ K: 'thousands', M: 'millions', B: 'billions' }[String(value)] ?? value}`;
    case 'negative':
      return off ? 'negatives with a minus' : 'negatives in parentheses';
    case 'prefix':
      return off ? 'no prefix' : `prefix “${value}”`;
    case 'suffix':
      return off ? 'no suffix' : `suffix “${value}”`;
    case 'label':
      return off ? 'default header text' : `header text “${value}”`;
    case 'tooltip':
      return off ? 'no tooltip' : 'tooltip';
    case 'icon': {
      if (off) return 'no icon';
      const icon = value as { name: string; position: string };
      return `${icon.name} icon ${icon.position} the label`;
    }
    case 'parts':
      return off ? 'default parts' : `parts: ${(value as string[]).join(', ')}`;
    case 'numberStyle':
      return off ? 'general number format' : `${NUMBER_STYLE_NAMES[String(value)] ?? value} format`;
    case 'decimals':
      return off ? 'default decimals' : `${value} decimal${value === 1 ? '' : 's'}`;
    case 'thousands':
      return off ? 'no thousands separators' : 'thousands separators';
    case 'signColors':
      return off ? 'not colored by sign' : 'colored by sign';
    case 'currency':
      return off ? 'US dollars' : `in ${value}`;
    case 'code':
      return off ? 'no format code' : `format code ${value}`;
    default:
      return key;
  }
}

export function describe(format: TextPatch | FormatPatch | ColumnFormat | TextFormat | HeaderPatch | HeaderSettings): string {
  const parts = Object.entries(format)
    .filter(([key]) => key !== 'header')
    .map(([key, value]) => describeKey(key, value));
  const header = (format as ColumnFormat).header;
  if (header) parts.push(`header ${describe(header)}`);
  return parts.join(', ') || 'no change';
}

/** "Price", "Price and Qty", "Price, Qty and Side", "Price, Qty and 3 more". */
export function columnList(colIds: readonly string[], ctx: ExplainContext): string {
  const names = colIds.map((id) => ctx.columnName?.(id) ?? id);
  if (names.length <= 1) return names[0] ?? 'no columns';
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** ["left", "right"] → "left and right". */
function listWords(words: string[]): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/* ───────────── Format operations ───────────── */

const columns = z.array(colIdSchema).min(1).max(1000);

/** Replaces one column's format, keeping the layout untouched when the result is the same. */
function setFormat(layout: Layout, colId: string, format: ColumnFormat | undefined): Layout {
  const current = layout.columns[colId];
  const next = compactFormat(format);
  if (sameJson(current?.format, next)) return layout;
  return withColumn(layout, colId, { ...current, format: next });
}

const patched = <T extends object>(base: T | undefined, patch: object): T => {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out as T;
};

export const formatUpdate = defineOp(
  'format.update',
  { columns, patch: formatPatchSchema },
  {
    apply: (layout, op) =>
      op.columns.reduce((l, id) => setFormat(l, id, patched(l.columns[id]?.format, op.patch)), layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: ${describe(op.patch)}`,
  },
);

export const formatUpdateHeader = defineOp(
  'format.updateHeader',
  { columns, patch: textPatchSchema },
  {
    apply: (layout, op) =>
      op.columns.reduce((l, id) => {
        const current = l.columns[id]?.format;
        return setFormat(l, id, { ...current, header: patched(current?.header, op.patch) });
      }, layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)} header: ${describe(op.patch)}`,
  },
);

export const formatClearHeader = defineOp(
  'format.clearHeader',
  { columns },
  {
    apply: (layout, op) =>
      op.columns.reduce((l, id) => {
        const current = l.columns[id]?.format;
        return current?.header ? setFormat(l, id, { ...current, header: undefined }) : l;
      }, layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: header format cleared`,
  },
);

export const formatSet = defineOp(
  'format.set',
  { columns, format: columnFormatSchema.nullable() },
  {
    apply: (layout, op) => op.columns.reduce((l, id) => setFormat(l, id, op.format ?? undefined), layout),
    explain: (op, ctx) =>
      `${columnList(op.columns, ctx)}: ${op.format && compactFormat(op.format) ? `format set to ${describe(op.format)}` : 'format cleared'}`,
  },
);

export const formatClearAll = defineOp(
  'format.clearAll',
  {},
  {
    apply: (layout) =>
      Object.keys(layout.columns).reduce((l, id) => setTemplates(setFormat(l, id, undefined), id, undefined), layout),
    explain: () => 'All column formats cleared',
  },
);

/* ───────────── Format templates ───────────── */

function setTemplates(layout: Layout, colId: string, templates: string[] | undefined): Layout {
  const current = layout.columns[colId];
  const next = templates?.length ? templates : undefined;
  if (sameJson(current?.templates, next)) return layout;
  return withColumn(layout, colId, { ...current, templates: next });
}

const BUILT_IN_NAMES = new Map(TEMPLATES.map((t) => [t.id, t.label]));
const templateName = (id: string, ctx: ExplainContext) => ctx.templateName?.(id) ?? BUILT_IN_NAMES.get(id) ?? id;

export const templateSave = defineOp(
  'template.save',
  { id: templateIdSchema, name: z.string().trim().min(1).max(100), format: columnFormatSchema },
  {
    apply: (layout, op) => {
      const format = compactFormat(op.format) ?? {};
      const next = { name: op.name, format };
      if (sameJson(layout.templates?.[op.id], next)) return layout;
      return { ...layout, templates: { ...layout.templates, [op.id]: next } };
    },
    explain: (op) => `Template “${op.name}” saved: ${describe(op.format)}`,
  },
);

export const templateRemove = defineOp(
  'template.remove',
  { id: templateIdSchema },
  {
    apply: (layout, op) => {
      if (!layout.templates?.[op.id]) return layout;
      const { [op.id]: _gone, ...rest } = layout.templates;
      const without: Layout = { ...layout, templates: Object.keys(rest).length ? rest : undefined };
      if (!without.templates) delete (without as { templates?: unknown }).templates;
      // Columns that used it lose it.
      return Object.entries(layout.columns).reduce(
        (l, [id, c]) => (c.templates?.includes(op.id) ? setTemplates(l, id, c.templates.filter((t) => t !== op.id)) : l),
        without,
      );
    },
    explain: (op, ctx) => `Template “${templateName(op.id, ctx)}” deleted`,
  },
);

export const formatAddTemplate = defineOp(
  'format.addTemplate',
  { columns, template: templateIdSchema },
  {
    // A template the layout doesn't know is left out; one already on a column moves to the top.
    apply: (layout, op) =>
      findTemplate(layout, op.template)
        ? op.columns.reduce((l, id) => setTemplates(l, id, [...(l.columns[id]?.templates ?? []).filter((t) => t !== op.template), op.template]), layout)
        : layout,
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: ${templateName(op.template, ctx)} template added`,
  },
);

export const formatRemoveTemplate = defineOp(
  'format.removeTemplate',
  { columns, template: templateIdSchema },
  {
    apply: (layout, op) => op.columns.reduce((l, id) => setTemplates(l, id, l.columns[id]?.templates?.filter((t) => t !== op.template)), layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: ${templateName(op.template, ctx)} template removed`,
  },
);

/** Sets one part of a column's settings, dropping it when empty. */
function setPart<K extends 'header' | 'cells' | 'editing'>(layout: Layout, colId: string, key: K, value: ColumnLayout[K] | undefined): Layout {
  const current = layout.columns[colId];
  const next = value && Object.values(value).some((v) => v !== undefined) ? value : undefined;
  if (sameJson(current?.[key], next)) return layout;
  return withColumn(layout, colId, { ...current, [key]: next });
}

export const headerUpdate = defineOp(
  'header.update',
  { columns, patch: headerPatchSchema },
  {
    apply: (layout, op) =>
      op.columns.reduce((l, id) => setPart(l, id, 'header', patched<HeaderSettings>(l.columns[id]?.header, op.patch)), layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: ${describe(op.patch)}`,
  },
);

export const cellsSetParts = defineOp(
  'cells.setParts',
  { columns, parts: cellPartsSchema.nullable() },
  {
    apply: (layout, op) =>
      op.columns.reduce((l, id) => {
        // Just the value is the default: store nothing for it.
        const plain = !op.parts || (op.parts.length === 1 && op.parts[0] === 'value');
        return setPart(l, id, 'cells', patched<CellSettings>(l.columns[id]?.cells, { parts: plain ? null : op.parts }));
      }, layout),
    explain: (op, ctx) =>
      `${columnList(op.columns, ctx)}: ${op.parts && op.parts.length > 1 ? `cell parts ${listWords(op.parts.map((p) => PART_NAMES[p]))}` : 'value only'}`,
  },
);

const PART_NAMES: Record<CellPart, string> = { change: 'change arrow', value: 'value', bar: 'data bar', badge: 'badge', pill: 'pill', heat: 'heat map', spark: 'sparkline' };

const cellsPatch = z
  .strictObject({ flash: z.enum(['change', 'tick']).nullable(), pills: pillsSchema.nullable(), barOf: colIdSchema.nullable() })
  .partial();

export const cellsUpdate = defineOp(
  'cells.update',
  { columns, patch: cellsPatch },
  {
    apply: (layout, op) => op.columns.reduce((l, id) => setPart(l, id, 'cells', patched<CellSettings>(l.columns[id]?.cells, op.patch)), layout),
    explain: (op, ctx) => {
      const { flash, pills, barOf } = op.patch;
      const parts = [
        flash !== undefined && (flash === 'tick' ? 'flash green up, red down' : flash === 'change' ? 'flash on change' : 'no flash'),
        pills !== undefined && (pills ? `pill colors for ${listWords(Object.keys(pills).slice(0, 3))}${Object.keys(pills).length > 3 ? ' and more' : ''}` : 'neutral pills'),
        barOf !== undefined && (barOf ? `data bar against ${ctx.columnName?.(barOf) ?? barOf}` : 'data bar against the largest value'),
      ].filter(Boolean);
      return `${columnList(op.columns, ctx)}: ${parts.join(', ') || 'no change'}`;
    },
  },
);

export const columnSet = defineOp(
  'column.set',
  { columns, column: columnLayoutSchema.nullable() },
  {
    apply: (layout, op) =>
      op.columns.reduce((l, id) => {
        const next = op.column ?? undefined;
        return sameJson(l.columns[id], next) ? l : withColumn(l, id, next);
      }, layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: ${op.column ? 'settings replaced' : 'reset to default'}`,
  },
);

export const columnReset = defineOp(
  'column.reset',
  { columns },
  {
    apply: (layout, op) => op.columns.reduce((l, id) => withColumn(l, id, undefined), layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: reset to default`,
  },
);

/* ───────────── Column groups ───────────── */

const group = groupIdSchema;
const label = z.string().trim().min(1).max(100);
const members = z.array(colIdSchema).max(1000);

/** Takes columns out of every group but `keep`, dropping groups left empty. */
function release(layout: Layout, colIds: readonly string[], keep?: string): Layout {
  const taken = new Set(colIds);
  return Object.entries(layout.groups ?? {}).reduce((l, [id, g]) => {
    if (id === keep || !g.columns.some((c) => taken.has(c))) return l;
    return withGroup(l, id, settle({ ...g, columns: g.columns.filter((c) => !taken.has(c)) }));
  }, layout);
}

/** Whether some member shows while the group is open, and some while it is closed. */
export function groupShowsValid(g: Pick<GroupLayout, 'columns' | 'show'>): boolean {
  return g.columns.some((c) => g.show?.[c] !== 'closed') && g.columns.some((c) => g.show?.[c] !== 'open');
}

/** Keeps `show` to current members; when a state would show nothing, every member always shows. */
function settle(g: GroupLayout): GroupLayout {
  const entries = Object.entries(g.show ?? {}).filter(([c]) => g.columns.includes(c));
  const { show: _s, ...rest } = g;
  const next = entries.length ? { ...rest, show: Object.fromEntries(entries) } : rest;
  return groupShowsValid(next) ? next : rest;
}

/** Applies a change to an existing group; the same layout when there is no such group or no change. */
function editGroup(layout: Layout, id: string, edit: (g: GroupLayout) => GroupLayout): Layout {
  const current = layout.groups?.[id];
  if (!current) return layout;
  const next = settle(edit(current));
  return sameJson(current, next) ? layout : withGroup(layout, id, next);
}

const groupLabel = (id: string, ctx: ExplainContext) => `group “${ctx.groupName?.(id) ?? id}”`;

export const groupCreate = defineOp(
  'group.create',
  { group, label, columns: members.min(1) },
  {
    apply: (layout, op) => {
      if (layout.groups?.[op.group]) return layout;
      const cols = [...new Set(op.columns)];
      return withGroup(release(layout, cols), op.group, { label: op.label, columns: cols });
    },
    explain: (op, ctx) => `group “${op.label}” made from ${columnList(op.columns, ctx)}`,
  },
);

export const groupRename = defineOp(
  'group.rename',
  { group, label },
  {
    apply: (layout, op) => editGroup(layout, op.group, (g) => ({ ...g, label: op.label })),
    explain: (op, ctx) => `${groupLabel(op.group, ctx)} renamed “${op.label}”`,
  },
);

export const groupStyle = defineOp(
  'group.style',
  { group, patch: textPatchSchema },
  {
    apply: (layout, op) =>
      editGroup(layout, op.group, (g) => {
        const format = compactFormat(patched<TextFormat>(g.format, op.patch)) as TextFormat | undefined;
        const { format: _f, ...rest } = g;
        return format ? { ...rest, format } : rest;
      }),
    explain: (op, ctx) => `${groupLabel(op.group, ctx)}: ${describe(op.patch)}`,
  },
);

export const groupSetChildren = defineOp(
  'group.setChildren',
  { group, columns: members },
  {
    apply: (layout, op) => {
      if (!layout.groups?.[op.group]) return layout;
      const cols = [...new Set(op.columns)];
      if (!cols.length) return withGroup(layout, op.group, undefined);
      return editGroup(release(layout, cols, op.group), op.group, (g) => ({ ...g, columns: cols }));
    },
    explain: (op, ctx) => `${groupLabel(op.group, ctx)}: ${op.columns.length ? `columns ${columnList(op.columns, ctx)}` : 'removed'}`,
  },
);

const SHOW_WORDS = { always: 'always shows', open: 'shows only while the group is open', closed: 'shows only while the group is closed' } as const;

/** When one member shows. Refused (the same layout) when a state would show no column. */
export const groupSetShow = defineOp(
  'group.setShow',
  { group, column: colIdSchema, show: z.enum(GROUP_SHOWS) },
  {
    apply: (layout, op) => {
      const g = layout.groups?.[op.group];
      if (!g?.columns.includes(op.column)) return layout;
      const { [op.column]: _old, ...others } = g.show ?? {};
      const show = op.show === 'always' ? others : { ...others, [op.column]: op.show };
      if (!groupShowsValid({ columns: g.columns, show })) return layout;
      return editGroup(layout, op.group, ({ show: _s, ...rest }) => (Object.keys(show).length ? { ...rest, show } : rest));
    },
    explain: (op, ctx) => `${groupLabel(op.group, ctx)}: ${columnList([op.column], ctx)} ${SHOW_WORDS[op.show]}`,
  },
);

export const groupSetKeepTogether = defineOp(
  'group.setKeepTogether',
  { group, keepTogether: z.boolean() },
  {
    apply: (layout, op) =>
      editGroup(layout, op.group, (g) => {
        const { keepTogether: _k, ...rest } = g;
        return op.keepTogether ? { ...rest, keepTogether: true } : rest;
      }),
    explain: (op, ctx) => `${groupLabel(op.group, ctx)}: ${op.keepTogether ? 'columns kept together' : 'columns can move out'}`,
  },
);

export const groupRemove = defineOp(
  'group.remove',
  { group },
  {
    apply: (layout, op) => withGroup(layout, op.group, undefined),
    explain: (op, ctx) => `${groupLabel(op.group, ctx)} ungrouped`,
  },
);

/* ───────────── Calculated columns ───────────── */

function withCalculated(layout: Layout, id: string, calc: CalculatedColumn | undefined): Layout {
  const all = { ...layout.calculated };
  if (calc) all[id] = calc;
  else delete all[id];
  const { calculated: _c, ...rest } = layout;
  return Object.keys(all).length ? { ...rest, calculated: all } : rest;
}

const calcWords = (id: string, ctx: ExplainContext) => `calculated column “${ctx.calcName?.(id) ?? id}”`;

export const calcAdd = defineOp(
  'calc.add',
  { id: group, name: label, expression: expressionSchema, after: colIdSchema.optional() },
  {
    apply: (layout, { op: _op, id, ...calc }) => (layout.calculated?.[id] || layout.columns[id] ? layout : withCalculated(layout, id, calc)),
    explain: (op) => `calculated column “${op.name}” added`,
  },
);

export const calcUpdate = defineOp(
  'calc.update',
  { id: group, name: label.optional(), expression: expressionSchema.optional() },
  {
    apply: (layout, { op: _op, id, ...patch }) => {
      const calc = layout.calculated?.[id];
      if (!calc) return layout;
      const next = { ...calc, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
      return sameJson(calc, next) ? layout : withCalculated(layout, id, next);
    },
    explain: (op, ctx) => `${op.name ? `calculated column “${op.name}”` : calcWords(op.id, ctx)}: ${[op.name && 'renamed', op.expression && 'new formula'].filter(Boolean).join(', ') || 'unchanged'}`,
  },
);

export const calcRemove = defineOp(
  'calc.remove',
  { id: group },
  {
    // The column's look and its place in a group go with it.
    apply: (layout, op) => (layout.calculated?.[op.id] ? withColumn(release(withCalculated(layout, op.id, undefined), [op.id]), op.id, undefined) : layout),
    explain: (op, ctx) => `${calcWords(op.id, ctx)} removed`,
  },
);

/* ───────────── Rules ───────────── */

function withRules(layout: Layout, rules: readonly Rule[]): Layout {
  const { rules: _r, ...rest } = layout;
  return rules.length ? { ...rest, rules } : rest;
}
const ruleById = (layout: Layout, id: string) => layout.rules?.find((r) => r.id === id);
const ruleWords = (id: string, ctx: ExplainContext) => `rule “${ctx.ruleName?.(id) ?? id}”`;

export const ruleAdd = defineOp(
  'rule.add',
  { rule: ruleSchema, index: z.number().int().min(0).optional() },
  {
    apply: (layout, op) => {
      const rules = [...(layout.rules ?? [])];
      if (rules.some((r) => r.id === op.rule.id)) return layout;
      rules.splice(op.index ?? rules.length, 0, op.rule);
      return withRules(layout, rules);
    },
    explain: (op) => `rule “${op.rule.name}” added`,
  },
);

const rulePatch = z.strictObject({
  name: label,
  target: z.enum(RULE_TARGETS as [RuleTarget, ...RuleTarget[]]),
  columns: members.nullable(),
  when: expressionSchema,
  style: textPatchSchema,
  stop: z.boolean(),
  flash: z.boolean(),
  mark: cssColor.nullable(),
  format: valueFormatPatchSchema.nullable(),
}).partial();

const TARGET_WORDS: Record<RuleTarget, string> = {
  cells: 'applies to cells',
  row: 'applies to the whole row',
  header: 'applies to headers',
  exclude: 'leaves matching rows out',
  delete: 'deletes rows as they start to match',
};

export const ruleUpdate = defineOp(
  'rule.update',
  { id: group, patch: rulePatch },
  {
    apply: (layout, op) => {
      const rule = ruleById(layout, op.id);
      if (!rule) return layout;
      const { style, columns, stop, flash, mark, format, ...rest } = op.patch;
      let next: Rule = { ...rule, ...rest };
      if (style) next.style = (compactFormat(patched<TextFormat>(rule.style, style)) as TextFormat | undefined) ?? {};
      if (columns !== undefined) {
        const { columns: _c, ...without } = next;
        next = columns === null || !columns.length ? without : { ...without, columns };
      }
      if (stop !== undefined) {
        const { stop: _s, ...without } = next;
        next = stop ? { ...without, stop: true } : without;
      }
      if (flash !== undefined) {
        const { flash: _f, ...without } = next;
        next = flash ? { ...without, flash: true } : without;
      }
      if (mark !== undefined) {
        const { mark: _m, ...without } = next;
        next = mark ? { ...without, mark } : without;
      }
      if (format !== undefined) {
        const { format: _v, ...without } = next;
        const merged = format && (compactFormat(patched<ValueFormat>(rule.format, format)) as ValueFormat | undefined);
        next = merged ? { ...without, format: merged } : without;
      }
      if (sameJson(rule, next)) return layout;
      return withRules(layout, layout.rules!.map((r) => (r.id === op.id ? next : r)));
    },
    explain: (op, ctx) => {
      const parts = [
        op.patch.name && `renamed “${op.patch.name}”`,
        op.patch.when && 'new condition',
        op.patch.target && TARGET_WORDS[op.patch.target],
        op.patch.columns !== undefined && (op.patch.columns?.length ? `columns ${columnList(op.patch.columns, ctx)}` : 'no columns'),
        op.patch.style && describe(op.patch.style),
        op.patch.stop !== undefined && (op.patch.stop ? 'stops later rules' : 'later rules still checked'),
        op.patch.flash !== undefined && (op.patch.flash ? 'flashes when a row starts to match' : 'no flash'),
        op.patch.mark !== undefined && (op.patch.mark ? 'corner mark' : 'no corner mark'),
        op.patch.format !== undefined && (op.patch.format ? `numbers ${describe(op.patch.format)}` : 'column’s own number format'),
      ].filter(Boolean);
      return `${ruleWords(op.id, ctx)}: ${parts.join(', ')}`;
    },
  },
);

export const ruleRemove = defineOp(
  'rule.remove',
  { id: group },
  {
    apply: (layout, op) => (ruleById(layout, op.id) ? withRules(layout, layout.rules!.filter((r) => r.id !== op.id)) : layout),
    explain: (op, ctx) => `${ruleWords(op.id, ctx)} deleted`,
  },
);

export const ruleReorder = defineOp(
  'rule.reorder',
  { ids: z.array(group).max(500) },
  {
    apply: (layout, op) => {
      const rules = layout.rules ?? [];
      const byId = new Map(rules.map((r) => [r.id, r]));
      // Named rules first, in the order given; any not named keep their order after them.
      const next = [...op.ids.flatMap((id) => byId.get(id) ?? []), ...rules.filter((r) => !op.ids.includes(r.id))];
      return next.every((r, i) => r === rules[i]) ? layout : withRules(layout, next);
    },
    explain: () => 'rules reordered',
  },
);

export const ruleToggle = defineOp(
  'rule.toggle',
  { id: group, on: z.boolean() },
  {
    apply: (layout, op) => {
      const rule = ruleById(layout, op.id);
      if (!rule || !rule.off === op.on) return layout;
      const { off: _o, ...rest } = rule;
      const next: Rule = op.on ? rest : { ...rest, off: true };
      return withRules(layout, layout.rules!.map((r) => (r.id === op.id ? next : r)));
    },
    explain: (op, ctx) => `${ruleWords(op.id, ctx)} switched ${op.on ? 'on' : 'off'}`,
  },
);

/* ───────────── Editing ───────────── */

const editingOf = (layout: Layout, id: string): EditingSettings => layout.columns[id]?.editing ?? {};
const setEditing = (layout: Layout, id: string, patch: Partial<Record<keyof EditingSettings, unknown>>) => {
  const next: Record<string, unknown> = { ...editingOf(layout, id) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || (Array.isArray(v) && !v.length)) delete next[k];
    else next[k] = v;
  }
  return setPart(layout, id, 'editing', next as EditingSettings);
};

export const editingSetEditable = defineOp(
  'editing.setEditable',
  { columns, editable: z.union([z.boolean(), expressionSchema]).nullable() },
  {
    apply: (layout, op) => op.columns.reduce((l, id) => setEditing(l, id, { editable: op.editable }), layout),
    explain: (op, ctx) =>
      `${columnList(op.columns, ctx)}: ${op.editable === null ? 'editing as the app set it' : op.editable === true ? 'always editable' : op.editable === false ? 'never editable' : `editable when ${op.editable}`}`,
  },
);

export const editingSetEditor = defineOp(
  'editing.setEditor',
  { columns, editor: editorSettingsSchema.nullable() },
  {
    apply: (layout, op) => op.columns.reduce((l, id) => setEditing(l, id, { editor: op.editor }), layout),
    explain: (op, ctx) => `${columnList(op.columns, ctx)}: ${op.editor ? `${op.editor.type} editor` : 'the app’s editor'}`,
  },
);

export const editingAddCheck = defineOp(
  'editing.addCheck',
  { column: colIdSchema, check: editCheckSchema },
  {
    apply: (layout, op) => {
      const checks = editingOf(layout, op.column).checks ?? [];
      return checks.some((c) => c.id === op.check.id) ? layout : setEditing(layout, op.column, { checks: [...checks, op.check] });
    },
    explain: (op, ctx) => `${columnList([op.column], ctx)}: check “${op.check.message}” added`,
  },
);

export const editingUpdateCheck = defineOp(
  'editing.updateCheck',
  {
    column: colIdSchema,
    id: z.string(),
    patch: z.strictObject({ when: expressionSchema, action: z.enum(['block', 'warn']), message: z.string().trim().min(1).max(300) }).partial(),
  },
  {
    apply: (layout, op) => {
      const checks = editingOf(layout, op.column).checks ?? [];
      const at = checks.findIndex((c) => c.id === op.id);
      if (at < 0) return layout;
      const next: EditCheck = { ...checks[at]!, ...Object.fromEntries(Object.entries(op.patch).filter(([, v]) => v !== undefined)) };
      return sameJson(next, checks[at]) ? layout : setEditing(layout, op.column, { checks: checks.map((c, i) => (i === at ? next : c)) });
    },
    explain: (op, ctx) => `${columnList([op.column], ctx)}: check changed`,
  },
);

export const editingRemoveCheck = defineOp(
  'editing.removeCheck',
  { column: colIdSchema, id: z.string() },
  {
    apply: (layout, op) => {
      const checks = editingOf(layout, op.column).checks ?? [];
      return checks.some((c) => c.id === op.id) ? setEditing(layout, op.column, { checks: checks.filter((c) => c.id !== op.id) }) : layout;
    },
    explain: (op, ctx) => `${columnList([op.column], ctx)}: check removed`,
  },
);

/* ───────────── Alerts ───────────── */

function withAlerts(layout: Layout, alerts: readonly Alert[]): Layout {
  const { alerts: _a, ...rest } = layout;
  return alerts.length ? { ...rest, alerts } : rest;
}
const alertWords = (id: string, ctx: ExplainContext) => `alert “${ctx.alertName?.(id) ?? id}”`;

export const alertAdd = defineOp(
  'alert.add',
  { alert: alertSchema },
  {
    apply: (layout, op) => (layout.alerts?.some((a) => a.id === op.alert.id) ? layout : withAlerts(layout, [...(layout.alerts ?? []), op.alert])),
    explain: (op) => `alert “${op.alert.name}” added`,
  },
);

export const alertUpdate = defineOp(
  'alert.update',
  {
    id: group,
    patch: z
      .strictObject({
        name: label,
        scope: z.enum(['row', 'book']),
        when: expressionSchema,
        severity: z.enum(['info', 'warning', 'critical']),
        message: z.string().trim().min(1).max(500),
        flash: z.boolean(),
        quietMs: z.number().int().min(0).max(86_400_000).nullable(),
      })
      .partial(),
  },
  {
    apply: (layout, op) => {
      const alert = layout.alerts?.find((a) => a.id === op.id);
      if (!alert) return layout;
      const next: Record<string, unknown> = { ...alert };
      for (const [k, v] of Object.entries(op.patch)) {
        if (v === undefined) continue;
        if (v === null || v === false) delete next[k];
        else next[k] = v;
      }
      return sameJson(alert, next) ? layout : withAlerts(layout, layout.alerts!.map((a) => (a.id === op.id ? (next as unknown as Alert) : a)));
    },
    explain: (op, ctx) => {
      const p = op.patch;
      const parts = [
        p.name && `renamed “${p.name}”`,
        p.scope && (p.scope === 'row' ? 'checks each row' : 'checks the whole book'),
        p.when && 'new condition',
        p.severity,
        p.message && 'new message',
        p.flash !== undefined && (p.flash ? 'flashes the row' : 'no flash'),
        p.quietMs !== undefined && `quiet for ${Math.round((p.quietMs ?? 30_000) / 1000)} s`,
      ].filter(Boolean);
      return `${alertWords(op.id, ctx)}: ${parts.join(', ')}`;
    },
  },
);

export const alertRemove = defineOp(
  'alert.remove',
  { id: group },
  {
    apply: (layout, op) => (layout.alerts?.some((a) => a.id === op.id) ? withAlerts(layout, layout.alerts.filter((a) => a.id !== op.id)) : layout),
    explain: (op, ctx) => `${alertWords(op.id, ctx)} deleted`,
  },
);

export const alertToggle = defineOp(
  'alert.toggle',
  { id: group, on: z.boolean() },
  {
    apply: (layout, op) => {
      const alert = layout.alerts?.find((a) => a.id === op.id);
      if (!alert || !alert.off === op.on) return layout;
      const { off: _o, ...rest } = alert;
      return withAlerts(layout, layout.alerts!.map((a) => (a.id === op.id ? (op.on ? rest : { ...rest, off: true as const }) : a)));
    },
    explain: (op, ctx) => `${alertWords(op.id, ctx)} switched ${op.on ? 'on' : 'off'}`,
  },
);

/* ───────────── Grid options ───────────── */

const optionName = z.string().regex(/^[a-z]\w*$/).max(100);
const showValue = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : typeof v === 'string' ? v : JSON.stringify(v));

export const optionsSet = defineOp(
  'options.set',
  {
    name: optionName,
    value: z.json(),
  },
  {
    apply: (layout, op) => {
      const issue = optionIssue(op.name, op.value);
      if (issue) throw new Error(issue);
      if (sameJson(layout.options?.[op.name], op.value)) return layout;
      return { ...layout, options: { ...layout.options, [op.name]: op.value as OptionValue } };
    },
    explain: (op) => `grid option ${op.name}: ${showValue(op.value)}`,
  },
);

export const optionsReset = defineOp(
  'options.reset',
  { names: z.array(optionName).min(1).max(400) },
  {
    apply: (layout, op) => {
      if (!op.names.some((n) => layout.options && Object.hasOwn(layout.options, n))) return layout;
      const options = Object.fromEntries(Object.entries(layout.options!).filter(([n]) => !op.names.includes(n)));
      const { options: _o, ...rest } = layout;
      return Object.keys(options).length ? { ...rest, options } : rest;
    },
    explain: (op) => `grid option${op.names.length > 1 ? 's' : ''} ${op.names.join(', ')} reset`,
  },
);

/* ───────────── Bulk edits ───────────── */

function withEdit(layout: Layout, edit: EditSettings): Layout {
  const { edit: _e, ...rest } = layout;
  if (sameJson(layout.edit ?? {}, edit)) return layout;
  return Object.keys(edit).length ? { ...rest, edit } : rest;
}

/** How many cells a change may touch before it asks, and k/M/B shorthand; `null` puts the default back. */
export const editUpdate = defineOp(
  'edit.update',
  { patch: z.strictObject({ confirmAbove: z.number().int().min(1).max(1_000_000).nullable(), shorthand: z.boolean().nullable() }).partial() },
  {
    apply: (layout, op) => {
      const edit: Record<string, unknown> = { ...layout.edit };
      if (op.patch.confirmAbove !== undefined) edit.confirmAbove = op.patch.confirmAbove ?? undefined;
      if (op.patch.shorthand !== undefined) edit.shorthand = op.patch.shorthand === false ? false : undefined;
      for (const k of Object.keys(edit)) if (edit[k] === undefined) delete edit[k];
      return withEdit(layout, edit as EditSettings);
    },
    explain: (op) =>
      listWords(
        [
          op.patch.confirmAbove !== undefined && `bulk edits ask above ${op.patch.confirmAbove ?? 50} cells`,
          op.patch.shorthand !== undefined && `k/M/B shorthand ${op.patch.shorthand === false ? 'off' : 'on'}`,
        ].filter(Boolean) as string[],
      ) || 'bulk edits unchanged',
  },
);

/** Adds an edit key, or replaces the one with its id. */
export const editSaveKey = defineOp(
  'edit.saveKey',
  { key: editKeySchema },
  {
    apply: (layout, op) => {
      const keys = layout.edit?.keys ?? [];
      const at = keys.findIndex((k) => k.id === op.key.id);
      return withEdit(layout, { ...layout.edit, keys: at < 0 ? [...keys, op.key] : keys.map((k, i) => (i === at ? op.key : k)) });
    },
    explain: (op, ctx) => `${op.key.key} key: ${describeEdit(op.key.op, op.key.value)}${op.key.columns ? ` on ${columnList(op.key.columns, ctx)}` : ''}`,
  },
);

export const editRemoveKey = defineOp(
  'edit.removeKey',
  { id: z.string() },
  {
    apply: (layout, op) => {
      const keys = layout.edit?.keys ?? [];
      if (!keys.some((k) => k.id === op.id)) return layout;
      const { keys: _k, ...edit } = layout.edit!;
      const rest = keys.filter((k) => k.id !== op.id);
      return withEdit(layout, rest.length ? { ...edit, keys: rest } : edit);
    },
    explain: () => 'edit key removed',
  },
);

/* ───────────── Views ───────────── */

function withViews(layout: Layout, views: readonly View[]): Layout {
  const { views: _v, ...rest } = layout;
  return views.length ? { ...rest, views } : rest;
}

/** Adds a saved filter, or replaces the one with its id. */
export const viewSave = defineOp(
  'view.save',
  { view: viewSchema },
  {
    apply: (layout, op) => {
      const views = layout.views ?? [];
      const at = views.findIndex((v) => v.id === op.view.id);
      if (at >= 0 && sameJson(views[at], op.view)) return layout;
      return withViews(layout, at < 0 ? [...views, op.view] : views.map((v, i) => (i === at ? op.view : v)));
    },
    explain: (op) => `filter “${op.view.name}” saved`,
  },
);

export const viewRemove = defineOp(
  'view.remove',
  { id: z.string() },
  {
    apply: (layout, op) => (layout.views?.some((v) => v.id === op.id) ? withViews(layout, layout.views.filter((v) => v.id !== op.id)) : layout),
    explain: (op, ctx) => `filter “${ctx.viewName?.(op.id) ?? op.id}” deleted`,
  },
);

/* ───────────── Row link and alert delivery ───────────── */

/** Follows a row picked in another grid, or stops (null). */
export const linkSet = defineOp(
  'link.set',
  { link: rowLinkSchema.nullable() },
  {
    apply: (layout, op) => {
      if (sameJson(layout.link ?? null, op.link)) return layout;
      const { link: _l, ...rest } = layout;
      return op.link ? { ...rest, link: op.link } : rest;
    },
    explain: (op) => (op.link ? `follows rows of “${op.link.grid}”` : 'stops following another grid'),
  },
);

/** At most this many alert toasts every 10 seconds; null for the default. */
export const alertLimit = defineOp(
  'alert.limit',
  { limit: z.number().int().min(1).max(50).nullable() },
  {
    apply: (layout, op) => {
      if ((layout.alertLimit ?? null) === op.limit) return layout;
      const { alertLimit: _a, ...rest } = layout;
      return op.limit === null ? rest : { ...rest, alertLimit: op.limit };
    },
    explain: (op) => (op.limit === null ? 'alert toasts limit reset' : `at most ${op.limit} alert toasts every 10 seconds`),
  },
);

/* ───────────── Theme ───────────── */

const THEME_NAMES: Record<(typeof THEME_COLORS)[number], string> = {
  tickUp: 'tick up',
  tickDown: 'tick down',
  flash: 'flash',
  rowHover: 'row hover',
  selection: 'selection',
  rangeFill: 'range fill',
  rangeBorder: 'range border',
  zebra: 'alternate rows',
  pinnedRow: 'pinned rows',
  header: 'header',
  gridLines: 'grid lines',
  columnHover: 'column hover',
};

/** Sets density and colors; `null` puts the theme's own back. Colors merge per color and per scheme. */
export const themeUpdate = defineOp(
  'theme.update',
  {
    patch: z
      .strictObject({
        density: z.enum(['compact', 'comfortable']).nullable(),
        colors: z.partialRecord(z.enum(THEME_COLORS), colorPairSchema.nullable()),
      })
      .partial(),
  },
  {
    apply: (layout, op) => {
      const theme: ThemeSettings = { ...layout.theme };
      if (op.patch.density !== undefined) {
        if (op.patch.density) theme.density = op.patch.density;
        else delete theme.density;
      }
      if (op.patch.colors) {
        const colors: Record<string, object> = { ...theme.colors };
        for (const [name, pair] of Object.entries(op.patch.colors)) {
          const next = pair ? Object.fromEntries(Object.entries({ ...colors[name], ...pair }).filter(([, v]) => v)) : {};
          if (Object.keys(next).length) colors[name] = next;
          else delete colors[name];
        }
        if (Object.keys(colors).length) theme.colors = colors;
        else delete theme.colors;
      }
      const { theme: _t, ...rest } = layout;
      if (sameJson(layout.theme ?? {}, theme)) return layout;
      return Object.keys(theme).length ? { ...rest, theme } : rest;
    },
    explain: (op) => {
      const parts = [
        op.patch.density !== undefined && (op.patch.density ? `${op.patch.density} density` : 'normal density'),
        ...Object.entries(op.patch.colors ?? {}).map(([n, pair]) => `${THEME_NAMES[n as keyof typeof THEME_NAMES]} color${pair ? '' : ' reset'}`),
      ].filter(Boolean) as string[];
      return `grid ${listWords(parts) || 'theme unchanged'}`;
    },
  },
);

/** Every operation the layout understands. */
export const OPERATIONS = [
  formatUpdate,
  formatUpdateHeader,
  formatClearHeader,
  formatSet,
  formatClearAll,
  templateSave,
  templateRemove,
  formatAddTemplate,
  formatRemoveTemplate,
  headerUpdate,
  cellsSetParts,
  cellsUpdate,
  columnSet,
  columnReset,
  groupCreate,
  groupRename,
  groupStyle,
  groupSetChildren,
  groupSetShow,
  calcAdd,
  calcUpdate,
  calcRemove,
  ruleAdd,
  ruleUpdate,
  ruleRemove,
  ruleReorder,
  ruleToggle,
  editingSetEditable,
  editingSetEditor,
  editingAddCheck,
  editingUpdateCheck,
  editingRemoveCheck,
  alertAdd,
  alertUpdate,
  alertRemove,
  alertToggle,
  optionsSet,
  optionsReset,
  themeUpdate,
  viewSave,
  viewRemove,
  linkSet,
  alertLimit,
  editUpdate,
  editSaveKey,
  editRemoveKey,
  groupSetKeepTogether,
  groupRemove,
] as const;

type AnyDef = (typeof OPERATIONS)[number];
export type Op = z.output<AnyDef['schema']>;
export type OpType = Op['op'];

/** Checks any operation (from the toolbar, a file, MCP or the assistant). */
export const opSchema = z.discriminatedUnion(
  'op',
  OPERATIONS.map((d) => d.schema) as unknown as [AnyDef['schema'], ...AnyDef['schema'][]],
);

const BY_TYPE = new Map<string, AnyDef>(OPERATIONS.map((d) => [d.type, d]));

function definition(op: Op): OpDefinition<string, Op> {
  const def = BY_TYPE.get(op.op);
  if (!def) throw new Error(`Unknown operation "${op.op}"`);
  return def as unknown as OpDefinition<string, Op>;
}

/** Checks an operation from outside the app and returns it typed. Throws a `ZodError` when invalid. */
export function parseOp(input: unknown): Op {
  return opSchema.parse(input) as Op;
}

/** Applies one checked operation. Returns the same layout when nothing changes. */
export function applyOp(layout: Layout, op: Op): Layout {
  return definition(op).apply(layout, op);
}

/** The operation in plain words, for undo, history and change lists. */
export function explainOp(op: Op, ctx: ExplainContext = {}): string {
  return sentence(definition(op).explain(op, ctx));
}
