import { describe, expect, it } from 'vitest';

import { layoutFileJsonSchema, layoutJsonSchema, opsJsonSchema, seedJsonSchema } from '../src';

describe('JSON Schema', () => {
  it('describes every operation, a layout and a seed file', () => {
    const ops = JSON.stringify(opsJsonSchema());
    for (const op of ['format.update', 'rule.add', 'view.save', 'link.set', 'alert.limit']) expect(ops).toContain(`"${op}"`);
    expect(layoutJsonSchema().properties).toHaveProperty('rules');
    const seed = seedJsonSchema();
    const layout = (seed.properties!.grids as { additionalProperties: { properties: { layouts: { items: { properties: object; required: string[] } } } } }).additionalProperties.properties.layouts
      .items;
    expect(layout.required).toEqual(['id', 'name']);
    expect(layout.properties).toHaveProperty('views');
    expect(layout.properties).not.toHaveProperty('schemaVersion');
    // Rule targets are listed, so an editor flags "colum".
    expect(JSON.stringify(layout)).toContain('"enum":["cells","row","header","exclude","delete"]');
    const file = layoutFileJsonSchema();
    expect(file.required).toEqual(expect.arrayContaining(['kind', 'grid', 'layouts']));
  });
});
