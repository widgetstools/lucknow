import type { GridApi } from 'ag-grid-community';
import { filterModelExpression, type View } from '@widgetstools/grid-config';
import { memo, useEffect, useId, useReducer, useRef, useState, useSyncExternalStore } from 'react';

import { useDataGrid } from '../context';
import type { RowViews } from '../views';
import { Icons } from '../icons';
import { countRows, useGridState } from '../useGridState';
import { MenuLabel, ToolbarMenu } from './Menu';
import { Toolbar, ToolbarButton, ToolbarSpacer } from './Toolbar';

const DEBOUNCE_MS = 150;
const nf = new Intl.NumberFormat();

const hasColumnFilters = (api: GridApi) => {
  const model = api.getFilterModel();
  return !!model && Object.keys(model).length > 0;
};

const readFilterRow = (api: GridApi) => api.getGridOption('defaultColDef')?.floatingFilter === true;

/**
 * A search box that filters rows on every column, plus the filtered row count; the saved filters
 * as pills with live counts (one click shows only their rows); saving the column filters as a new
 * pill; and the filter row, where number and date columns read typed filters (>100, Q1 2025).
 *
 * The input is uncontrolled: typing never renders React. The text goes straight to the grid
 * (`quickFilterText`, debounced), and the box follows the grid if the filter is set through the API.
 */
export const QuickFilterToolbar = memo(function QuickFilterToolbar() {
  const { api, views, formats, openInspector } = useDataGrid();
  const layout = useSyncExternalStore(formats.subscribe, () => formats.layout.layout);
  useSyncExternalStore(views.subscribe, views.getVersion);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const filterRow = !!api && readFilterRow(api);
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const counts = useGridState(api, ['rowDataUpdated', 'filterChanged'], countRows, { total: 0, shown: 0 });
  const columnFilters = useGridState(api, ['filterChanged'], hasColumnFilters, false);

  // The grid owns the filter text; mirror it into the box (initial gridOptions, or API changes).
  useEffect(() => {
    const el = input.current;
    if (!api || !el) return;
    const sync = () => {
      // The grid fires filterChanged while it is being destroyed, when its options can no longer be read.
      if (document.activeElement === el || api.isDestroyed()) return;
      const text = api.getGridOption('quickFilterText') ?? '';
      if (el.value !== text) el.value = text;
    };
    sync();
    api.addEventListener('filterChanged', sync);
    return () => {
      clearTimeout(timer.current);
      if (!api.isDestroyed()) api.removeEventListener('filterChanged', sync);
    };
  }, [api]);

  const apply = (value: string, delay: number) => {
    clearTimeout(timer.current);
    const run = () => api && !api.isDestroyed() && api.setGridOption('quickFilterText', value);
    if (delay) timer.current = setTimeout(run, delay);
    else run();
  };

  const clear = () => {
    if (input.current) input.current.value = '';
    apply('', 0);
  };

  const filtered = counts.shown !== counts.total;

  return (
    <Toolbar label="Quick filter toolbar" id="quickFilter">
      <div className="wt-dg-search">
        <label htmlFor={inputId} className="wt-dg-search-icon">
          <Icons.search />
          <span className="wt-dg-sr-only">Quick filter</span>
        </label>
        <input
          ref={input}
          id={inputId}
          type="search"
          placeholder="Filter all columns…"
          defaultValue=""
          disabled={!api}
          onChange={(e) => apply(e.target.value, DEBOUNCE_MS)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && e.currentTarget.value) {
              e.preventDefault();
              clear();
            }
          }}
        />
        {/* Hidden by CSS while the box is empty, so it needs no state. */}
        <button type="button" className="wt-dg-search-clear" aria-label="Clear quick filter" title="Clear" onClick={clear}>
          <Icons.close />
        </button>
      </div>
      <span className="wt-dg-muted" aria-live="polite">
        {filtered ? `${nf.format(counts.shown)} of ${nf.format(counts.total)} rows` : `${nf.format(counts.total)} rows`}
      </span>
      <LinkChip state={views.linkState()} onToggle={(on) => views.follow(on)} />
      {(layout.views ?? []).length > 0 && (
        <div className="wt-dg-pills" role="group" aria-label="Saved filters">
          {layout.views!.map((v) => (
            <Pill key={v.id} view={v} on={views.isOn(v.id)} count={views.count(v.id)} onToggle={() => views.toggle(v.id)} />
          ))}
        </div>
      )}
      <ToolbarSpacer />
      {columnFilters && <SaveFilter />}
      {columnFilters && <ToolbarButton label="Clear column filters" icon={<Icons.filter />} onClick={() => api?.setFilterModel(null)} />}
      {openInspector && <ToolbarButton label="Edit filters" showLabel={false} icon={<Icons.sliders />} title="Edit saved filters" onClick={() => openInspector(undefined, { section: 'filters' })} />}
      <ToolbarButton
        label="Filter row"
        showLabel={false}
        icon={<Icons.filterRow />}
        title="Show the filter row: type >100, 100..150, Q1 2025 in number and date columns"
        pressed={filterRow}
        disabled={!api}
        onClick={() => {
          if (!api) return;
          api.setGridOption('defaultColDef', { ...api.getGridOption('defaultColDef'), floatingFilter: !filterRow });
          rerender();
        }}
      />
    </Toolbar>
  );
});

const nf0 = new Intl.NumberFormat();

/** A saved filter: its name and live count; pressed while it filters. */
function Pill({ view, on, count, onToggle }: { view: View; on: boolean; count: number | undefined; onToggle: () => void }) {
  return (
    <button type="button" className="wt-dg-pill" aria-pressed={on} title={view.when} onClick={onToggle} style={view.color ? ({ '--wt-dg-pill': view.color } as never) : undefined}>
      <span className="wt-dg-pill-dot" aria-hidden="true" />
      {view.name}
      <span className="wt-dg-pill-count">{count === undefined ? '…' : nf0.format(count)}</span>
    </button>
  );
}

/** The grid this one follows: the row picked there; click to stop following for now, or follow again. */
function LinkChip({ state, onToggle }: { state: ReturnType<RowViews['linkState']>; onToggle: (on: boolean) => void }) {
  if (!state) return null;
  return (
    <button
      type="button"
      className="wt-dg-pill is-link"
      aria-pressed={state.on}
      title={state.on ? `Shows the rows of the row picked in ${state.name}. Click to show every row` : `Click to follow the row picked in ${state.name} again`}
      onClick={() => onToggle(!state.on)}
    >
      <Icons.link />
      {state.name}
      <span className="wt-dg-pill-count">{state.row ?? 'no row picked'}</span>
    </button>
  );
}

const slug = (name: string) => `v-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'filter'}`;

/** Saves the column filters as a new pill, named here. Filters with no condition form (dates, custom) are left out and named. */
function SaveFilter() {
  const { api, formats } = useDataGrid();
  const [name, setName] = useState('');
  const [said, setSaid] = useState('');
  const columnName = (id: string) => formats.layout.columnName?.(id) ?? id;
  const save = (close: () => void) => {
    if (!api || !name.trim()) return;
    const { when, skipped } = filterModelExpression((api.getFilterModel() ?? {}) as never, columnName);
    if (!when) return setSaid(`Can’t save ${skipped.map(columnName).join(', ')} as a condition`);
    const views = formats.layout.layout.views ?? [];
    let id = slug(name);
    for (let n = 2; views.some((v) => v.id === id && v.name !== name.trim()); n++) id = `${slug(name)}-${n}`;
    formats.layout.apply({ op: 'view.save', view: { id, name: name.trim().slice(0, 60), when } });
    // The pill now does what the column filters did.
    api.setFilterModel(null);
    setName('');
    setSaid(skipped.length ? `Left out: ${skipped.map(columnName).join(', ')}` : '');
    close();
  };
  return (
    <ToolbarMenu label="Save filter" title="Save the column filters as a pill" trigger={<><Icons.bookmark /><span>Save filter</span></>} caret={false}>
      {(close) => (
        <>
          <MenuLabel>Save the column filters as a pill</MenuLabel>
          <div className="wt-dg-menu-form">
            <input
              aria-label="Filter name"
              placeholder="Open orders"
              maxLength={60}
              value={name}
              onChange={(e) => (setName(e.target.value), setSaid(''))}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save(close))}
            />
            <button type="button" disabled={!name.trim()} onClick={() => save(close)}>
              Save
            </button>
          </div>
          {said && <p className="wt-dg-history-empty">{said}</p>}
        </>
      )}
    </ToolbarMenu>
  );
}
