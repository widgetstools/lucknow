import { z } from 'zod';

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
  colIdSchema,
  columnLayoutSchema,
  groupIdSchema,
  headerPatchSchema,
  withColumn,
  withGroup,
  type GroupLayout,
  type CellPart,
  type ColumnLayout,
  type HeaderPatch,
  type HeaderSettings,
  type Layout,
} from './layout';

/** What `explain()` may ask about the grid: display names of columns and groups. */
export interface ExplainContext {
  columnName?: (colId: string) => string | undefined;
  groupName?: (groupId: string) => string | undefined;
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
      Object.keys(layout.columns).reduce((l, id) => setFormat(l, id, undefined), layout),
    explain: () => 'All column formats cleared',
  },
);

/** Sets one part of a column's settings, dropping it when empty. */
function setPart<K extends 'header' | 'cells'>(layout: Layout, colId: string, key: K, value: ColumnLayout[K] | undefined): Layout {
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
        return setPart(l, id, 'cells', plain ? undefined : { parts: op.parts as CellPart[] });
      }, layout),
    explain: (op, ctx) =>
      `${columnList(op.columns, ctx)}: ${op.parts && op.parts.length > 1 ? `cell parts ${listWords(op.parts.map((p) => PART_NAMES[p]))}` : 'value only'}`,
  },
);

const PART_NAMES: Record<CellPart, string> = { change: 'change arrow', value: 'value', bar: 'data bar', badge: 'badge' };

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

/** Keeps `whenClosed` to current members, and at least one child showing; unset when empty. */
function settle(g: GroupLayout): GroupLayout {
  const hidden = g.whenClosed?.filter((c) => g.columns.includes(c));
  const { whenClosed: _w, ...rest } = g;
  return hidden?.length && hidden.length < g.columns.length ? { ...rest, whenClosed: hidden } : rest;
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

export const groupSetCollapsible = defineOp(
  'group.setCollapsible',
  { group, whenClosed: members.nullable() },
  {
    apply: (layout, op) => editGroup(layout, op.group, (g) => ({ ...g, whenClosed: op.whenClosed ?? undefined })),
    explain: (op, ctx) =>
      `${groupLabel(op.group, ctx)}: ${op.whenClosed?.length ? `hides ${columnList(op.whenClosed, ctx)} when closed` : 'not collapsible'}`,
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

/** Every operation the layout understands. Later phases add rules, calculated columns and more. */
export const OPERATIONS = [
  formatUpdate,
  formatUpdateHeader,
  formatClearHeader,
  formatSet,
  formatClearAll,
  headerUpdate,
  cellsSetParts,
  columnSet,
  columnReset,
  groupCreate,
  groupRename,
  groupStyle,
  groupSetChildren,
  groupSetCollapsible,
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
