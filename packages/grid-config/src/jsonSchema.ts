import { z } from 'zod';

import { layoutFileSchema } from './file';
import { layoutSchema } from './layout';
import { opSchema } from './ops';
import { seedColumnSchema } from './seed';

type JsonSchema = Record<string, unknown> & { properties?: Record<string, JsonSchema>; required?: string[] };

const toJson = (schema: z.ZodType) => z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any', target: 'draft-07' }) as JsonSchema;

/** Every operation as JSON Schema: what MCP tools and the assistant accept. */
export function opsJsonSchema(): JsonSchema {
  return toJson(opSchema);
}

/** A layout as JSON Schema (the `layout` of a `.gridlayout.json` file). */
export function layoutJsonSchema(): JsonSchema {
  return toJson(layoutSchema);
}

/**
 * `seed.json` as JSON Schema, for editors that check the file as you type (VS Code's
 * `jsonValidation`, `"$schema"` in the file). A seed layout is a layout with an id and a name, and
 * no schema version. Made as one schema, so every reference resolves from the root.
 */
export function seedJsonSchema(): JsonSchema {
  const id = z.string().min(1).max(100);
  const layout = layoutSchema as unknown as z.ZodObject<{ columns: z.ZodType }>;
  const seedLayout = layout.omit({ schemaVersion: true } as never).extend({
    id,
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    columns: layout.shape.columns.optional(),
  });
  const seed = z.strictObject({
    $schema: z.string().optional(),
    seedVersion: z.number().int().min(1).describe('Raise it when global layouts change.'),
    grids: z
      .record(
        id,
        z.strictObject({
          columns: z.array(seedColumnSchema).optional(),
          gridOptions: z.record(z.string(), z.unknown()).optional(),
          defaultLayout: id.optional().describe('Id of the layout a grid opens with.'),
          layouts: z.array(seedLayout).optional(),
        }),
      )
      .describe('The app’s grids, by gridId.'),
  });
  return { ...toJson(seed), title: 'Grid Studio seed' };
}

/** A `.gridlayout.json` file (layouts exported from a grid) as JSON Schema. */
export function layoutFileJsonSchema(): JsonSchema {
  return { ...toJson(layoutFileSchema), title: 'Grid Studio layouts' };
}
