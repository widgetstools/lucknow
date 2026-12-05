import { useColorScheme } from '@widgetstools/design-system/react';
import type { GridOptions } from 'ag-grid-community';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import {
  DataGrid,
  Icons,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSpacer,
  useDataGrid,
} from '../src';
import { columnDefs, fillColumnDefs, makeFills, makeOrders, newOrder, symbols, type Fill, type Order } from './data';
import seed from './seed.json';
import './styles.css';

// Grid Studio loads the first time the inspector opens.
const loadStudio = () => import('@widgetstools/datagrid-studio');
// Development only: lets Copilot or Claude Code (through @widgetstools/grid-mcp) drive the grids.
const bridge = import.meta.env.DEV ? () => import('../src/bridge') : undefined;

const nf = new Intl.NumberFormat();

/**
 * A custom toolbar, passed as children: ticks prices on random rows through the grid API.
 * Updates go to the grid as async transactions; the counter is written to the DOM directly, so a
 * stream of ticks never renders React.
 */
function LivePricesToolbar() {
  const { api } = useDataGrid<Order>();
  const [running, setRunning] = useState(false);
  const counter = useRef<HTMLSpanElement>(null);
  const ticks = useRef(0);

  useEffect(() => {
    if (!running || !api) return;
    const timer = setInterval(() => {
      const update: Order[] = [];
      const count = api.getDisplayedRowCount();
      for (let i = 0; i < 20 && count; i++) {
        const node = api.getDisplayedRowAtIndex(Math.floor(Math.random() * count));
        if (node?.data) {
          const move = 1 + (Math.random() - 0.5) / 200;
          update.push({ ...node.data, price: Math.round(node.data.price * move * 100) / 100 });
        }
      }
      api.applyTransactionAsync({ update });
      ticks.current += update.length;
      if (counter.current) counter.current.textContent = `${nf.format(ticks.current)} updates`;
    }, 250);
    return () => clearInterval(timer);
  }, [api, running]);

  return (
    <>
      <ToolbarGroup label="Live prices">
        <ToolbarButton
          label={running ? 'Stop live prices' : 'Start live prices'}
          pressed={running}
          onClick={() => setRunning((r) => !r)}
          disabled={!api}
        />
        <span ref={counter} className="wt-dg-muted">
          0 updates
        </span>
      </ToolbarGroup>
      <ToolbarSpacer />
      <ToolbarButton
        label="Show AAPL only"
        icon={<Icons.filter />}
        onClick={() => api?.setColumnFilterModel('symbol', { filterType: 'set', values: ['AAPL'] }).then(() => api.onFilterChanged())}
      />
      <span className="wt-dg-muted">{symbols.length} symbols</span>
    </>
  );
}

/**
 * The demo page: orders over their fills, filling the window. The grid is created once from `gridOptions`
 * and driven only through its API. seed.json supplies grid options and the global layouts; the
 * layout menu saves your own in IndexedDB.
 */
function App() {
  // Created once: the grid reads these at creation and ignores later renders.
  const [gridOptions] = useState<GridOptions<Order>>(() => ({
    rowData: makeOrders(2000),
    columnDefs,
    getRowId: (p) => p.data.orderId,
    cellFlashDuration: 400,
  }));
  // The fills grid follows the order focused above: its layout's link (seed.json) matches Order.
  const [fillOptions] = useState<GridOptions<Fill>>(() => ({
    rowData: makeFills(gridOptions.rowData!),
    columnDefs: fillColumnDefs,
    getRowId: (p) => p.data.fillId,
  }));
  // Puts the `dark` class on <html>; the grid follows it.
  useColorScheme({ storageKey: 'wt-datagrid-demo-scheme', defaultScheme: 'dark' });

  // "/" jumps to the quick filter, as in most terminals.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== '/' || target.closest('input, textarea, [contenteditable="true"], .ag-cell-inline-editing')) return;
      const input = document.querySelector<HTMLInputElement>('.wt-dg-search input');
      if (input) {
        e.preventDefault();
        input.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="bg-background flex h-full flex-col gap-1 p-1 text-xs">
      <div className="min-h-0 flex-[2]">
        <DataGrid<Order>
          title="Orders"
          gridId="orders-blotter"
          assistant={{ url: '/api/grid-assistant', holdBack: ['account'] }}
          seed={seed}
          studio={loadStudio}
          bridge={bridge}
          gridOptions={gridOptions}
          customToolbarLabel="Live prices"
          licenseKey={import.meta.env.VITE_AG_GRID_LICENSE_KEY}
          newRow={newOrder}
          exportFileName="orders"
        >
          <LivePricesToolbar />
        </DataGrid>
      </div>
      <div className="min-h-0 flex-1">
        <DataGrid<Fill>
          title="Fills"
          gridId="order-fills"
          seed={seed}
          studio={loadStudio}
          bridge={bridge}
          gridOptions={fillOptions}
          toolbars={{ format: false, edit: false }}
          licenseKey={import.meta.env.VITE_AG_GRID_LICENSE_KEY}
          exportFileName="fills"
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
