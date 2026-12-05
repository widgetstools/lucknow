import type { GridApi } from 'ag-grid-community';
import { memo, useMemo, type ReactNode } from 'react';

import { useDataGrid } from '../context';
import { Icons } from '../icons';
import { LayoutMenu } from '../layouts/LayoutMenu';
import { AlertBell } from './AlertBell';
import { countRows, useGridState } from '../useGridState';
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator, ToolbarSpacer } from './Toolbar';

const nf = new Intl.NumberFormat();

const readRows = (api: GridApi) => countRows(api).total;
const readOpenPanel = (api: GridApi) =>
  api.isSideBarVisible() && api.isToolPanelShowing() ? api.getOpenedToolPanel() : null;

/** Title, row count, saved layouts, the alerts bell, column and filter panels, column sizing, layout reset and export. */
export const MainToolbar = memo(function MainToolbar({ title }: { title?: ReactNode }) {
  const { api, exportFileName, openInspector, openAssistant } = useDataGrid();
  // Rows only change count when row data does (not on sorting, scrolling or cell updates).
  const rows = useGridState(api, ['rowDataUpdated'], readRows, 0);
  const openPanel = useGridState(api, ['toolPanelVisibleChanged'], readOpenPanel, null);
  // Fixed for the life of the grid: which features are there.
  const features = useMemo(
    () => ({
      sideBar: !!api && !!api.getGridOption('sideBar') && api.isModuleRegistered('SideBarModule'),
      csv: !!api?.isModuleRegistered('CsvExportModule'),
      excel: !!api?.isModuleRegistered('ExcelExportModule'),
    }),
    [api],
  );

  const togglePanel = (key: string) => {
    if (!api) return;
    if (readOpenPanel(api) === key) {
      api.closeToolPanel();
      api.setSideBarVisible(false);
    } else {
      api.setSideBarVisible(true);
      api.openToolPanel(key);
    }
  };

  return (
    <Toolbar label="Main toolbar" id="main">
      {title != null && <div className="wt-dg-title">{title}</div>}
      <span className="wt-dg-badge" aria-label={`${rows} rows`}>
        {nf.format(rows)} rows
      </span>
      <LayoutMenu />
      <ToolbarSpacer />
      <AlertBell />
      {features.sideBar && (
        <>
          <ToolbarGroup label="Panels">
            <ToolbarButton
              label="Columns"
              icon={<Icons.columns />}
              pressed={openPanel === 'columns'}
              onClick={() => togglePanel('columns')}
            />
            <ToolbarButton
              label="Filters"
              icon={<Icons.filter />}
              pressed={openPanel === 'filters'}
              onClick={() => togglePanel('filters')}
            />
          </ToolbarGroup>
          <ToolbarSeparator />
        </>
      )}
      {openInspector && (
        <>
          <ToolbarButton
            label="Customize"
            title={`Customize the focused column: header, cells and number format (${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘I' : 'Ctrl+I'})`}
            icon={<Icons.sliders />}
            onClick={() => openInspector()}
            disabled={!api}
          />
          <ToolbarButton
            label="Grid options"
            title="Grid options: every AG Grid option, by its type"
            showLabel={false}
            icon={<Icons.settings />}
            onClick={() => openInspector(undefined, { section: 'options' })}
            disabled={!api}
          />
          {openAssistant && (
            <ToolbarButton
              label="Ask"
              title={`Ask the assistant for changes in words (${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘J' : 'Ctrl+J'})`}
              icon={<Icons.wand />}
              onClick={() => openAssistant()}
              disabled={!api}
            />
          )}
          <ToolbarSeparator />
        </>
      )}
      <ToolbarGroup label="Column sizing">
        <ToolbarButton
          label="Autosize"
          title="Size every column to fit its content"
          icon={<Icons.autosize />}
          onClick={() => api?.autoSizeAllColumns()}
          disabled={!api}
        />
        <ToolbarButton
          label="Fit"
          title="Size columns to fill the grid width"
          icon={<Icons.fit />}
          onClick={() => api?.sizeColumnsToFit()}
          disabled={!api}
        />
        <ToolbarButton
          label="Reset"
          title="Restore the original column order, widths, sorting and visibility"
          icon={<Icons.reset />}
          onClick={() => api?.resetColumnState()}
          disabled={!api}
        />
      </ToolbarGroup>
      {(features.csv || features.excel) && (
        <>
          <ToolbarSeparator />
          <ToolbarGroup label="Export">
            {features.csv && (
              <ToolbarButton
                label="CSV"
                title="Export the visible rows to CSV"
                icon={<Icons.download />}
                onClick={() => api?.exportDataAsCsv({ fileName: `${exportFileName}.csv` })}
              />
            )}
            {features.excel && (
              <ToolbarButton
                label="Excel"
                title="Export the visible rows to Excel"
                icon={<Icons.download />}
                onClick={() => api?.exportDataAsExcel({ fileName: `${exportFileName}.xlsx` })}
              />
            )}
          </ToolbarGroup>
        </>
      )}
    </Toolbar>
  );
});
