import type { GridApi } from 'ag-grid-community';
import { memo, useEffect, useId, useRef } from 'react';

import { useDataGrid } from '../context';
import { Icons } from '../icons';
import { countRows, useGridState } from '../useGridState';
import { Toolbar, ToolbarButton, ToolbarSpacer } from './Toolbar';

const DEBOUNCE_MS = 150;
const nf = new Intl.NumberFormat();

const hasColumnFilters = (api: GridApi) => {
  const model = api.getFilterModel();
  return !!model && Object.keys(model).length > 0;
};

/**
 * A search box that filters rows on every column, plus the filtered row count.
 *
 * The input is uncontrolled: typing never renders React. The text goes straight to the grid
 * (`quickFilterText`, debounced), and the box follows the grid if the filter is set through the API.
 */
export const QuickFilterToolbar = memo(function QuickFilterToolbar() {
  const { api } = useDataGrid();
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
      if (document.activeElement === el) return;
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
      <ToolbarSpacer />
      {columnFilters && (
        <ToolbarButton label="Clear column filters" icon={<Icons.filter />} onClick={() => api?.setFilterModel(null)} />
      )}
    </Toolbar>
  );
});
