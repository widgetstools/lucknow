import { compactFormat, type ColumnFormat } from './format';
import type { Layout } from './layout';
import { TEMPLATES } from './presets';

const BUILT_IN = new Map(TEMPLATES.map((t) => [t.id, t]));

/** A template's name and format: one saved in the layout, or a built-in one. */
export function findTemplate(layout: Layout, id: string): { name: string; format: ColumnFormat; builtIn: boolean } | undefined {
  const saved = layout.templates?.[id];
  if (saved) return { ...saved, builtIn: false };
  const t = BUILT_IN.get(id);
  return t && { name: t.label, format: t.format, builtIn: true };
}

/** Formats merged in order, header with header: a later one wins where two set the same key. */
export function mergeFormats(list: readonly (ColumnFormat | undefined)[]): ColumnFormat | undefined {
  const out: ColumnFormat = {};
  for (const f of list) {
    if (!f) continue;
    const { header, ...rest } = f;
    Object.assign(out, rest);
    if (header) out.header = { ...out.header, ...header };
  }
  return compactFormat(out);
}

const resolved = new WeakMap<Layout, Map<string, ColumnFormat | undefined>>();

/** A column's format as it shows: its templates in order, then its own format over them. */
export function resolveFormat(layout: Layout, colId: string): ColumnFormat | undefined {
  const column = layout.columns[colId];
  if (!column?.templates?.length) return column?.format;
  let byColumn = resolved.get(layout);
  if (!byColumn) resolved.set(layout, (byColumn = new Map()));
  if (!byColumn.has(colId)) byColumn.set(colId, mergeFormats([...column.templates.map((t) => findTemplate(layout, t)?.format), column.format]));
  return byColumn.get(colId);
}

/** The id to save a template under: the saved one with that name (to update it), or a new one. */
export function templateIdFor(layout: Layout, name: string): string {
  const same = Object.entries(layout.templates ?? {}).find(([, t]) => t.name.toLowerCase() === name.trim().toLowerCase());
  if (same) return same[0];
  const base = `t-${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'template'
  }`;
  let id = base;
  for (let n = 2; layout.templates?.[id] || BUILT_IN.has(id); n++) id = `${base}-${n}`;
  return id;
}
