import type { GridApi } from 'ag-grid-community';
import type { Layout } from '@widgetstools/grid-config';

import type { LayoutSession } from './layouts/session';
import { readEditable, toggleEditing } from './toolbars/EditToolbar';
import type { PaletteAction } from './types';
import type { RowViews } from './views';

/** The grid's own actions for the command palette: the toolbars' buttons, by name, and the saved filters. */
export function gridActions(api: GridApi, layouts: LayoutSession | null, fileName: string, views?: RowViews, layout?: Layout): PaletteAction[] {
  const actions: PaletteAction[] = [
    { id: 'autosize', label: 'Autosize columns', keywords: 'fit content width', run: () => api.autoSizeAllColumns() },
    { id: 'fit', label: 'Fit columns to the grid', keywords: 'size width fill', run: () => api.sizeColumnsToFit() },
    { id: 'reset', label: 'Reset column order and widths', keywords: 'restore sort visibility', run: () => api.resetColumnState() },
    { id: 'editing', label: readEditable(api) ? 'Turn editing off' : 'Turn editing on', keywords: 'edit cells', run: () => toggleEditing(api) },
  ];
  if (api.isModuleRegistered('CsvExportModule')) actions.push({ id: 'csv', label: 'Export to CSV', keywords: 'download', run: () => api.exportDataAsCsv({ fileName: `${fileName}.csv` }) });
  if (api.isModuleRegistered('ExcelExportModule'))
    actions.push({ id: 'excel', label: 'Export to Excel', keywords: 'download xlsx', run: () => api.exportDataAsExcel({ fileName: `${fileName}.xlsx` }) });
  for (const v of layout?.views ?? [])
    if (views) actions.push({ id: `view:${v.id}`, label: `${views.isOn(v.id) ? 'Stop filtering by' : 'Filter by'} ${v.name}`, keywords: 'pill saved filter view', run: () => views.toggle(v.id) });
  if (layouts?.dirty) {
    if (layouts.canSave) actions.push({ id: 'save', label: `Save layout ${layouts.current?.name ?? ''}`.trim(), keywords: 'keep changes', run: () => void layouts.save() });
    actions.push({ id: 'discard', label: 'Discard layout changes', keywords: 'revert unsaved', run: () => layouts.discard() });
  }
  return actions;
}
