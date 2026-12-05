import type { GridApi, IRowNode } from 'ag-grid-community';
import { EDIT_OPS, EDIT_SYMBOLS, parseAmount, type EditKey, type EditOp } from '@widgetstools/grid-config';
import { memo, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react';

import { useDataGrid } from '../context';
import type { EditJournal, EditPlan, JournalEntry } from '../edits';
import { Icons } from '../icons';
import { useGridState } from '../useGridState';
import { MenuItem, MenuLabel, MenuSeparator, ToolbarMenu } from './Menu';
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator, ToolbarSpacer } from './Toolbar';

const readSelected = (api: GridApi) => api.getSelectedNodes().length;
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

const OP_NAMES: Record<EditOp, string> = { set: 'Set', add: 'Add', subtract: 'Subtract', multiply: 'Multiply', divide: 'Divide' };
const SOURCE_NAMES: Record<JournalEntry['source'], string> = { cell: 'Cell', paste: 'Paste', fill: 'Fill', bar: 'Edit bar', nudge: 'Nudge', shortcut: 'Shortcut', app: 'App' };
const show = (v: unknown) => (v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 6 }) : String(v));
const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

/**
 * Turn editing on and off; add and delete rows; the edit bar, which sets, adds to, subtracts from,
 * multiplies or divides the selected cells (with a preview, and a confirm above the layout's
 * threshold); the edit keys; and the edit journal, with undo, redo and undo to here.
 */
export const EditToolbar = memo(function EditToolbar() {
  const { api, newRow, journal, formats } = useDataGrid();
  const selected = useGridState(api, ['selectionChanged', 'rowDataUpdated'], readSelected, 0);
  useSyncExternalStore(
    (fn) => journal.subscribe(fn),
    () => journal.entries,
  );
  const layout = useSyncExternalStore(formats.subscribe, () => formats.layout.layout);
  const settings = layout.edit;
  // The grid's defaultColDef is the truth, read on each render (a cheap lookup).
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!api) return;
    const set = editingListeners.get(api) ?? new Set();
    editingListeners.set(api, set.add(rerender));
    return () => void set.delete(rerender);
  }, [api]);
  const editable = !!api && readEditable(api);
  const targets = useGridState(api, ['cellSelectionChanged', 'selectionChanged', 'cellFocused', 'rowDataUpdated'], () => journal.targets().length, 0);

  const [op, setOp] = useState<EditOp>('set');
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<EditPlan | null>(null);
  const [said, setSaid] = useState('');
  const amount = useMemo(() => parseAmount(text, settings?.shorthand !== false) ?? (op === 'set' && text.trim() ? text.trim() : undefined), [text, op, settings?.shorthand]);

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

  const commit = (p: EditPlan) => {
    journal.apply(p, 'bar');
    setPlan(null);
    setSaid(`${p.what}: ${plural(p.cells.length, 'cell')} changed`);
  };
  // Small, clean changes go straight in; a big one, or one with refused cells, shows its preview first.
  const run = () => {
    if (amount === undefined) return;
    const p = journal.plan(op, amount);
    const refused = Object.values(p.refused).reduce((a, b) => a + b, 0);
    if (p.cells.length && !refused && p.cells.length <= (settings?.confirmAbove ?? 50)) commit(p);
    else setPlan(p);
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
        <ToolbarButton label={selected ? `Delete (${selected})` : 'Delete'} title="Delete the selected rows" icon={<Icons.trash />} disabled={!selected} onClick={deleteSelected} />
      </ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Edit bar">
        <span className="wt-dg-edit-target" title="Cells the edit bar changes: the selected range, the selected rows in the focused column, or the focused cell">
          {targets ? plural(targets, 'cell') : 'Select cells'}
        </span>
        <div className="wt-dg-segment" role="radiogroup" aria-label="Operation">
          {EDIT_OPS.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={op === o} aria-label={OP_NAMES[o]} title={OP_NAMES[o]} className={op === o ? 'is-pressed' : undefined} onClick={() => setOp(o)}>
              {EDIT_SYMBOLS[o]}
            </button>
          ))}
        </div>
        <input
          className="wt-dg-edit-value"
          aria-label="Edit value"
          placeholder={settings?.shorthand === false ? 'Value' : 'Value · k M B'}
          value={text}
          onChange={(e) => (setText(e.target.value), setPlan(null), setSaid(''))}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), run())}
        />
        <ToolbarButton label="Apply" icon={<Icons.check />} disabled={!api || amount === undefined || !targets} onClick={run} title="Apply to the selected cells (Enter)" />
        <span className="wt-dg-edit-said" aria-live="polite">
          {said}
        </span>
      </ToolbarGroup>
      <ToolbarSpacer />
      <KeysMenu keys={settings?.keys ?? []} confirmAbove={settings?.confirmAbove ?? 50} />
      <HistoryMenu journal={journal} />
      <ToolbarGroup label="History">
        <ToolbarButton label="Undo" showLabel={false} icon={<Icons.undo />} title="Undo edit (⌘Z / Ctrl+Z)" disabled={!journal.undoSize} onClick={() => journal.undo()} />
        <ToolbarButton label="Redo" showLabel={false} icon={<Icons.redo />} title="Redo edit (⌘⇧Z / Ctrl+Y)" disabled={!journal.redoSize} onClick={() => journal.redo()} />
      </ToolbarGroup>
      {plan && <Preview plan={plan} onApply={() => commit(plan)} onCancel={() => setPlan(null)} />}
    </Toolbar>
  );
});

/** What a bulk edit will do, before it does it: the count, the first few changes, and what it leaves alone and why. */
function Preview({ plan, onApply, onCancel }: { plan: EditPlan; onApply: () => void; onCancel: () => void }) {
  const refused = Object.entries(plan.refused);
  const n = plan.cells.length;
  return (
    <div className="wt-dg-edit-preview" role="dialog" aria-label="Edit preview" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="wt-dg-edit-preview-title">
        {plan.what}: {n ? `${plural(n, 'cell')} change` : 'nothing to change'}
      </div>
      {n > 0 && (
        <table>
          <tbody>
            {plan.cells.slice(0, 5).map((c) => (
              <tr key={`${c.rowId}|${c.colId}`}>
                <td>{c.rowId}</td>
                <td>{show(c.before)}</td>
                <td aria-hidden="true">→</td>
                <td>{show(c.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {n > 5 && <p>and {plural(n - 5, 'more cell')}</p>}
      {refused.map(([why, count]) => (
        <p key={why} className="is-refused">
          {plural(count, 'cell')} left alone: {why}
        </p>
      ))}
      <div className="wt-dg-edit-preview-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="is-primary" disabled={!n} onClick={onApply} autoFocus>
          Apply {plural(n, 'change')}
        </button>
      </div>
    </div>
  );
}

const ROW_LIMIT = 100;

/** The journal: every edit, newest first, with its source, cells, before and after, and undo to here. */
function HistoryMenu({ journal }: { journal: EditJournal }) {
  const entries = journal.entries;
  return (
    <ToolbarMenu label={`Edit history, ${journal.undoSize} to undo`} title="Edit history" trigger={<><Icons.history /><span>{journal.undoSize} to undo</span></>} className="wt-dg-history-trigger">
      {() => (
        <div className="wt-dg-history">
          <MenuLabel>
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'} · {journal.undoSize} to undo · {journal.redoSize} to redo
          </MenuLabel>
          {entries.length ? (
            <table aria-label="Edit journal">
              <thead>
                <tr>
                  {['Time', 'Source', 'What', 'Cells', 'Row', 'Before', 'After', 'Status', ''].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...entries]
                  .reverse()
                  .slice(0, ROW_LIMIT)
                  .map((e) => {
                    const one = e.cells.length === 1 ? e.cells[0] : undefined;
                    const rows = new Set(e.cells.map((c) => c.rowId));
                    return (
                      <tr key={e.id} className={e.status === 'undone' ? 'is-undone' : undefined}>
                        <td>{new Date(e.time).toLocaleTimeString()}</td>
                        <td>{SOURCE_NAMES[e.source]}</td>
                        <td>{e.what}</td>
                        <td>{e.cells.length.toLocaleString('en-US')}</td>
                        <td>{rows.size === 1 ? [...rows][0] : `${rows.size} rows`}</td>
                        <td>{one ? show(one.before) : '—'}</td>
                        <td>{one ? show(one.after) : '—'}</td>
                        <td>{e.status === 'done' ? 'Done' : 'Undone'}</td>
                        <td>
                          {e.status === 'done' && (
                            <button type="button" data-menu-focus onClick={() => journal.undoTo(e.id)} aria-label={`Undo to here: ${e.what}`}>
                              Undo to here
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          ) : (
            <p className="wt-dg-history-empty">Typed, pasted and bulk edits, nudges and shortcuts appear here, one line each, newest first.</p>
          )}
        </div>
      )}
    </ToolbarMenu>
  );
}

const KEY_OPS: EditOp[] = ['add', 'subtract', 'multiply', 'divide', 'set'];

/** The edit keys: list, add and remove; and when a bulk edit asks first. */
function KeysMenu({ keys, confirmAbove }: { keys: readonly EditKey[]; confirmAbove: number }) {
  const { api, formats } = useDataGrid();
  const [key, setKey] = useState('');
  const [op, setOp] = useState<EditOp>('add');
  const [value, setValue] = useState('');
  const [here, setHere] = useState(true);
  const colId = api?.getFocusedCell()?.column.getColId();
  const amount = parseAmount(value);
  const k = key === '-' || key === '+' ? key : key.toUpperCase();
  const valid = /^[+\-A-Z]$/.test(k) && amount !== undefined;
  const name = (id: string) => formats.layout.columnName?.(id) ?? id;

  const save = () => {
    if (!valid) return;
    const id = `k-${k === '+' ? 'plus' : k === '-' ? 'minus' : k}-${here && colId ? colId.replace(/[^\w-]/g, '_') : 'all'}`.slice(0, 64);
    formats.layout.apply({ op: 'edit.saveKey', key: { id, key: k, op, value: amount, ...(here && colId && { columns: [colId] }) } });
    setKey('');
    setValue('');
  };

  return (
    <ToolbarMenu label="Edit keys" title="Keys that edit the selected cells" trigger={<><Icons.keyboard /><span>Keys</span></>} active={keys.length > 0}>
      {() => (
        <>
          <MenuLabel>Plus / minus and shortcuts</MenuLabel>
          {keys.length ? (
            keys.map((b) => (
              <MenuItem key={b.id} hint="Remove" onSelect={() => formats.layout.apply({ op: 'edit.removeKey', id: b.id })}>
                <kbd>{b.key}</kbd> {EDIT_SYMBOLS[b.op]} {b.value.toLocaleString('en-US')} · {b.columns ? b.columns.map(name).join(', ') : 'number columns'}
              </MenuItem>
            ))
          ) : (
            <p className="wt-dg-history-empty">None yet, so a stray key never edits a cell.</p>
          )}
          <MenuSeparator />
          <div className="wt-dg-menu-form wt-dg-key-form">
            <input aria-label="Key" placeholder="Key" maxLength={1} value={key} onChange={(e) => setKey(e.target.value)} />
            <select aria-label="Key operation" value={op} onChange={(e) => setOp(e.target.value as EditOp)}>
              {KEY_OPS.map((o) => (
                <option key={o} value={o}>
                  {EDIT_SYMBOLS[o]}
                </option>
              ))}
            </select>
            <input aria-label="Key value" placeholder="1" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save())} />
            <button type="button" disabled={!valid} onClick={save}>
              Add
            </button>
          </div>
          <label className="wt-dg-menu-check-row">
            <input type="checkbox" checked={here && !!colId} disabled={!colId} onChange={(e) => setHere(e.target.checked)} />
            {colId ? `Only on ${name(colId)}` : 'On every number column'}
          </label>
          <MenuSeparator />
          <label className="wt-dg-menu-check-row">
            Ask before changing more than
            <input
              aria-label="Ask above cells"
              type="number"
              min={1}
              defaultValue={confirmAbove}
              onBlur={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= 1 && n !== confirmAbove) formats.layout.apply({ op: 'edit.update', patch: { confirmAbove: n === 50 ? null : n } });
              }}
            />
            cells
          </label>
        </>
      )}
    </ToolbarMenu>
  );
}
