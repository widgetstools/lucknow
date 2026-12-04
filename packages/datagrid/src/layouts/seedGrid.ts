import type { ColDef, GridOptions } from 'ag-grid-community';
import type { Seed, SeedColumn } from '@widgetstools/grid-config';

const DATA_TYPES = { text: 'text', number: 'number', date: 'dateString', boolean: 'boolean' } as const;

function columnDef(c: SeedColumn): ColDef {
  const def: ColDef = { colId: c.colId, field: c.field ?? c.colId };
  if (c.headerName) def.headerName = c.headerName;
  if (c.type) def.cellDataType = DATA_TYPES[c.type];
  if (c.type === 'number') def.type = 'numericColumn';
  if (c.width) def.initialWidth = c.width;
  if (c.editable !== undefined) def.editable = c.editable;
  return def;
}

/**
 * Grid options from a seed for one grid: its plain-JSON options, then the app's own on top. The
 * seed's columns are used only when the app gives none, so a grid can boot from the seed alone.
 */
export function withSeed<TData>(options: GridOptions<TData>, seed: Seed | undefined, gridId: string | undefined): GridOptions<TData> {
  const grid = gridId ? seed?.grids[gridId] : undefined;
  if (!grid) return options;
  const merged = { ...(grid.gridOptions as GridOptions<TData>), ...options };
  if (!options.columnDefs && grid.columns) merged.columnDefs = grid.columns.map(columnDef);
  return merged;
}
