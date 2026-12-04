import type { GridApi } from 'ag-grid-community';

import type { LayoutSession } from './layouts/session';
import { readEditable, toggleEditing } from './toolbars/EditToolbar';
import type { PaletteAction } from './types';

/** The grid's own actions for the command palette: the toolbars' buttons, by name. */
export function gridActions(api: GridApi, layouts: LayoutSession | null, fileName: string): PaletteAction[] {
  const actions: PaletteAction[] = [
    { id: 'autosize', label: 'Autosize columns', keywords: 'fit content width', run: () => api.autoSizeAllColumns() },
    { id: 'fit', label: 'Fit columns to the grid', keywords: 'size width fill', run: () => api.sizeColumnsToFit() },
    { id: 'reset', label: 'Reset column order and widths', keywords: 'restore sort visibility', run: () => api.resetColumnState() },
    { id: 'editing', label: readEditable(api) ? 'Turn editing off' : 'Turn editing on', keywords: 'edit cells', run: () => toggleEditing(api) },
  ];
  if (api.isModuleRegistered('CsvExportModule')) actions.push({ id: 'csv', label: 'Export to CSV', keywords: 'download', run: () => api.exportDataAsCsv({ fileName: `${fileName}.csv` }) });
  if (api.isModuleRegistered('ExcelExportModule'))
    actions.push({ id: 'excel', label: 'Export to Excel', keywords: 'download xlsx', run: () => api.exportDataAsExcel({ fileName: `${fileName}.xlsx` }) });
  if (layouts?.dirty) {
    if (layouts.canSave) actions.push({ id: 'save', label: `Save layout ${layouts.current?.name ?? ''}`.trim(), keywords: 'keep changes', run: () => void layouts.save() });
    actions.push({ id: 'discard', label: 'Discard layout changes', keywords: 'revert unsaved', run: () => layouts.discard() });
  }
  return actions;
}
