import type { GridApi, IRowNode } from 'ag-grid-community';
import { memo, useEffect, useMemo, useReducer } from 'react';

import { useDataGrid } from '../context';
import { Icons } from '../icons';
import { useGridState } from '../useGridState';
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator, ToolbarSpacer } from './Toolbar';

const readSelected = (api: GridApi) => api.getSelectedNodes().length;
const readHistory = (api: GridApi) => ({ undo: api.getCurrentUndoSize(), redo: api.getCurrentRedoSize() });
export const readEditable = (api: GridApi) => api.getGridOption('defaultColDef')?.editable === true;

// AG Grid fires no public event when defaultColDef changes: the toolbars showing it listen here.
const editingListeners = new WeakMap<GridApi, Set<() => void>>();

/** Turns editing on or off for every column that doesn't say otherwise (the toolbar or the palette). */
export function toggleEditing(api: GridApi) {
  const next = !readEditable(api);
  if (!next) api.stopEditing();
  api.setGridOption('defaultColDef', { ...api.getGridOption('defaultColDef'), editable: next });
  editingListeners.get(api)?.forEach((fn) => fn());
}

/** Starts editing the first editable cell of a row. */
function editRow(api: GridApi, node: IRowNode) {
  if (node.rowIndex == null) return;
  api.ensureNodeVisible(node);
  const column = api.getAllDisplayedColumns().find((c) => c.isCellEditable(node));
  if (column) {
    api.setFocusedCell(node.rowIndex, column);
    api.startEditingCell({ rowIndex: node.rowIndex, colKey: column });
  }
}

/** Turn editing on and off, add and delete rows, undo and redo. */
export const EditToolbar = memo(function EditToolbar() {
  const { api, newRow } = useDataGrid();
  const selected = useGridState(api, ['selectionChanged', 'rowDataUpdated'], readSelected, 0);
  const undoAvailable = useMemo(() => !!api?.isModuleRegistered('UndoRedoEditModule'), [api]);
  const history = useGridState(
    undoAvailable ? api : null,
    ['cellValueChanged', 'undoEnded', 'redoEnded', 'rowDataUpdated'],
    readHistory,
    { undo: 0, redo: 0 },
  );
  // The grid's defaultColDef is the truth, read on each render (a cheap lookup).
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!api) return;
    const set = editingListeners.get(api) ?? new Set();
    editingListeners.set(api, set.add(rerender));
    return () => void set.delete(rerender);
  }, [api]);
  const editable = !!api && readEditable(api);

  const addRow = () => {
    if (!api) return;
    const result = api.applyTransaction({ add: [{ ...newRow() }], addIndex: 0 });
    const node = result?.add[0];
    if (node && readEditable(api)) {
      // Wait for the new row to be rendered before starting the editor.
      requestAnimationFrame(() => !api.isDestroyed() && editRow(api, node));
    } else if (node) {
      api.ensureNodeVisible(node);
    }
  };

  const deleteSelected = () => {
    if (!api) return;
    const rows = api.getSelectedRows();
    if (rows.length) api.applyTransaction({ remove: rows });
  };

  return (
    <Toolbar label="Edit toolbar" id="edit">
      <ToolbarButton
        label={editable ? 'Editing on' : 'Editing off'}
        title="Allow cells to be edited (double-click or Enter)"
        icon={<Icons.pencil />}
        pressed={editable}
        disabled={!api}
        onClick={() => api && toggleEditing(api)}
      />
      <ToolbarSeparator />
      <ToolbarGroup label="Rows">
        <ToolbarButton label="Add row" icon={<Icons.plus />} disabled={!api} onClick={addRow} />
        <ToolbarButton
          label={selected ? `Delete (${selected})` : 'Delete'}
          title="Delete the selected rows"
          icon={<Icons.trash />}
          disabled={!selected}
          onClick={deleteSelected}
        />
      </ToolbarGroup>
      <ToolbarSpacer />
      {undoAvailable && (
        <ToolbarGroup label="History">
          <ToolbarButton label="Undo" showLabel={false} icon={<Icons.undo />} title="Undo cell edit" disabled={!history.undo} onClick={() => api?.undoCellEditing()} />
          <ToolbarButton label="Redo" showLabel={false} icon={<Icons.redo />} title="Redo cell edit" disabled={!history.redo} onClick={() => api?.redoCellEditing()} />
        </ToolbarGroup>
      )}
    </Toolbar>
  );
});
