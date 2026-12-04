import { z } from 'zod';

import { LAYOUT_SCHEMA_VERSION, layoutSchema, type Layout } from './layout';

/**
 * `seed.json`: ships with the app and describes its grids: base columns, grid options, the global
 * layouts every user gets (read-only), and which one a grid opens with. Developers edit it in the
 * repository; it reaches users with the next deploy.
 */
export interface Seed {
  $schema?: string;
  /** Raise it when global layouts change. */
  seedVersion: number;
  grids: Record<string, SeedGrid>;
}

export interface SeedGrid {
  /** Base columns, used when the app gives the grid no `columnDefs` of its own. */
  columns?: SeedColumn[];
  /** Plain-JSON grid options, applied under the app's own. */
  gridOptions?: Record<string, unknown>;
  /** Id of the global layout a grid opens with when the user has picked no default. */
  defaultLayout?: string;
  layouts?: SeedLayout[];
}

export type SeedColumnType = 'text' | 'number' | 'date' | 'boolean';

export interface SeedColumn {
  colId: string;
  field?: string;
  headerName?: string;
  type?: SeedColumnType;
  width?: number;
  editable?: boolean;
}

/** A global layout: its id and name, and the layout itself without the schema version. */
export interface SeedLayout extends Omit<Layout, 'schemaVersion'> {
  id: string;
  name: string;
  description?: string;
}

const id = z.string().min(1).max(100);

const seedColumnSchema = z.strictObject({
  colId: id,
  field: z.string().min(1).max(200).optional(),
  headerName: z.string().max(200).optional(),
  type: z.enum(['text', 'number', 'date', 'boolean']).optional(),
  width: z.number().int().min(20).max(2000).optional(),
  editable: z.boolean().optional(),
});

const seedLayoutSchema = z
  .strictObject({
    id,
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    columns: z.unknown().optional(),
    state: z.unknown().optional(),
  })
  .transform((value, ctx) => {
    // The layout part goes through the layout schema, so seed layouts follow the same rules.
    const checked = layoutSchema.safeParse({ schemaVersion: LAYOUT_SCHEMA_VERSION, columns: value.columns ?? {}, state: value.state });
    if (!checked.success) {
      for (const issue of checked.error.issues) ctx.addIssue({ ...issue, code: 'custom', message: issue.message });
      return z.NEVER;
    }
    return { ...value, ...checked.data } as SeedLayout & { schemaVersion: number };
  });

export const seedSchema = z.strictObject({
  $schema: z.string().optional(),
  seedVersion: z.number().int().min(1),
  grids: z.record(
    id,
    z.strictObject({
      columns: z.array(seedColumnSchema).optional(),
      gridOptions: z.record(z.string(), z.json()).optional(),
      defaultLayout: id.optional(),
      layouts: z.array(seedLayoutSchema).optional(),
    }),
  ),
});

/** Checks a seed file. Throws a `ZodError` that says what is wrong and where. */
export function parseSeed(input: unknown): Seed {
  return seedSchema.parse(input) as Seed;
}

/** A global layout as a layout. */
export function seedLayout(layout: SeedLayout): Layout {
  return { schemaVersion: LAYOUT_SCHEMA_VERSION, columns: layout.columns, ...(layout.state ? { state: layout.state } : {}) };
}
