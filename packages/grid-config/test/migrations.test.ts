import { describe, expect, it } from 'vitest';

import { LAYOUT_SCHEMA_VERSION, LayoutVersionError, makeLayoutFile, migrateLayout, parseLayout, parseLayoutFile } from '../src';

describe('layout migrations', () => {
  it('reads current layouts as they are', () => {
    const layout = { schemaVersion: LAYOUT_SCHEMA_VERSION, columns: { price: { format: { bold: true } } } };
    expect(migrateLayout(layout)).toBe(layout);
    expect(parseLayout(layout)).toEqual(layout);
  });

  it('runs each step from the saved version up to the current one', () => {
    // A made-up history: version 2 kept the column settings under `cols`; version 3 moved them back.
    const steps = {
      1: (l: Record<string, unknown>) => ({ ...l, cols: l.columns, columns: undefined }),
      2: (l: Record<string, unknown>) => {
        const { cols, ...rest } = l;
        return { ...rest, columns: cols };
      },
    };
    expect(migrateLayout({ schemaVersion: 1, columns: { a: {} } }, steps, 3)).toEqual({ schemaVersion: 3, columns: { a: {} } });
    expect(() => migrateLayout({ schemaVersion: 1, columns: {} }, { 1: steps[1] }, 3)).toThrow('No migration from layout schema 2 to 3');
  });

  it('refuses a layout from a newer version, in files too', () => {
    const newer = { schemaVersion: LAYOUT_SCHEMA_VERSION + 1, columns: {} };
    expect(() => parseLayout(newer)).toThrow(LayoutVersionError);
    expect(() => parseLayout(newer)).toThrow(/newer version of Grid Studio/);
    const file = makeLayoutFile('orders', [{ name: 'Mine', layout: newer as never }]);
    expect(() => parseLayoutFile(file)).toThrow(LayoutVersionError);
    // Not a layout at all: left for the schema check to describe.
    expect(migrateLayout('nope')).toBe('nope');
    expect(() => parseLayout({ columns: {} })).toThrow(/schemaVersion/);
  });
});
