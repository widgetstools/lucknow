import { z } from 'zod';

import { layoutSchema, type Layout } from './layout';
import { migrateLayout } from './migrations';

/**
 * A `.gridlayout.json` file: one or more layouts of one grid, exported to share. Plain JSON that
 * anyone can import; importing checks it against the same schema as everything else.
 */
export interface LayoutFile {
  $schema?: string;
  kind: 'gridlayout';
  fileVersion: 1;
  /** The grid the layouts belong to, e.g. `orders-blotter`. */
  grid: string;
  exportedAt: string;
  layouts: LayoutFileEntry[];
}

export interface LayoutFileEntry {
  name: string;
  /** Who made it, shown under "Shared with me" after an import. */
  origin?: string;
  layout: Layout;
  /** Earlier versions, oldest first, when exported with history. */
  history?: { version: number; savedAt: string; layout: Layout }[];
}

const name = z.string().min(1).max(100);

export const layoutFileSchema: z.ZodType<LayoutFile> = z.strictObject({
  $schema: z.string().optional(),
  kind: z.literal('gridlayout'),
  fileVersion: z.literal(1),
  grid: z.string().min(1).max(100),
  exportedAt: z.string().max(40),
  layouts: z
    .array(
      z.strictObject({
        name,
        origin: z.string().max(100).optional(),
        layout: layoutSchema,
        history: z
          .array(z.strictObject({ version: z.number().int().min(1), savedAt: z.string().max(40), layout: layoutSchema }))
          .max(500)
          .optional(),
      }),
    )
    .min(1)
    .max(200),
});

/** Checks a layout file (already parsed from JSON). Throws a `ZodError` when invalid. */
export function parseLayoutFile(input: unknown): LayoutFile {
  return layoutFileSchema.parse(migrateFile(input));
}

/** The file with each layout, and each saved version of it, brought up to the current schema. */
function migrateFile(input: unknown): unknown {
  const file = input as { layouts?: unknown };
  if (!Array.isArray(file?.layouts)) return input;
  const entry = (e: { layout?: unknown; history?: unknown }) =>
    typeof e !== 'object' || !e ? e : { ...e, layout: migrateLayout(e.layout), ...(Array.isArray(e.history) && { history: e.history.map((h) => (typeof h === 'object' && h ? { ...h, layout: migrateLayout(h.layout) } : h)) }) };
  return { ...file, layouts: file.layouts.map(entry) };
}

export function makeLayoutFile(grid: string, layouts: LayoutFileEntry[], now = new Date()): LayoutFile {
  return { kind: 'gridlayout', fileVersion: 1, grid, exportedAt: now.toISOString(), layouts };
}

/** `Risk check` → `risk-check.gridlayout.json`. */
export function layoutFileName(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layouts';
  return `${slug}.gridlayout.json`;
}

/** A name not in `taken`: `Risk check` → `Risk check (2)`. */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  for (let n = 2; ; n++) if (!used.has(`${name} (${n})`)) return `${name} (${n})`;
}
