import type { GridApi } from 'ag-grid-community';
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { AlertCenter, AlertNotice } from '../alerts';
import { useDataGrid } from '../context';
import { Icons } from '../icons';
import { MenuItem, MenuLabel, MenuSeparator, ToolbarMenu } from './Menu';
import { cx, ToolbarSeparator } from './Toolbar';

const SHOWN = 20;
const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * The alerts bell, once the layout has alerts or a notice was logged: how many notices came since
 * it was last opened, and the latest ones. Opening it
 * marks them read; a notice about a row shows that row. Pause holds every toast back (alerts still
 * fire and go to the log) until it is turned off, then one toast sums up what came meanwhile.
 */
export function AlertBell() {
  const { api, alerts, formats, openInspector } = useDataGrid();
  useSyncExternalStore(alerts.onChange, alerts.getVersion);
  const hasAlerts = useSyncExternalStore(formats.subscribe, () => !!formats.layout.layout.alerts?.length);
  const { unread, paused } = alerts;
  // Only where there is something to hear: alerts in the layout, or notices in the log.
  if (!hasAlerts && !alerts.log.length && !paused) return null;
  const label = `Alerts${unread ? `, ${unread} unread` : ''}${paused ? ', toasts paused' : ''}`;

  return (
    <>
      <ToolbarMenu
        label={label}
        caret={false}
        active={paused}
        trigger={
          <>
            {paused ? <Icons.bellOff /> : <Icons.bell />}
            {unread > 0 && (
              <span className="wt-dg-bell-count" aria-hidden="true">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </>
        }
      >
        {(close) => <BellMenu alerts={alerts} api={api} close={close} openPanel={openInspector && (() => (openInspector(undefined, { section: 'alerts' }), close()))} />}
      </ToolbarMenu>
      <ToolbarSeparator />
    </>
  );
}

function BellMenu({ alerts, api, close, openPanel }: { alerts: AlertCenter; api: GridApi | null; close: () => void; openPanel: (() => void) | null }) {
  // The ones that were unread when it opened stay marked while it is open.
  const [fresh] = useState(() => alerts.unread);
  useEffect(() => alerts.markRead(), [alerts]);
  const shown = alerts.log.slice(0, SHOWN);

  const showRow = (n: AlertNotice) => {
    const node = n.rowId ? api?.getRowNode(n.rowId) : undefined;
    if (!api || !node) return;
    api.ensureNodeVisible(node, 'middle');
    api.flashCells({ rowNodes: [node] });
    close();
  };

  return (
    <>
      <MenuItem checked={alerts.paused} onSelect={() => alerts.pause(!alerts.paused)} hint="still logged">
        Pause toasts
      </MenuItem>
      <MenuSeparator />
      <MenuLabel>{alerts.log.length ? `Latest ${shown.length} of ${alerts.log.length}` : 'No alerts yet'}</MenuLabel>
      <div className="wt-dg-bell-list">
        {shown.map((n, i) => (
          <button
            key={n.id}
            type="button"
            role="menuitem"
            className={cx('wt-dg-bell-item', `is-${n.severity}`, i < fresh && 'is-unread')}
            disabled={!n.rowId || !api?.getRowNode(n.rowId)}
            onClick={() => showRow(n)}
          >
            <span className="wt-dg-bell-dot" aria-hidden="true" />
            <span className="wt-dg-bell-text">
              <span className="wt-dg-bell-message">{n.message}</span>
              <span className="wt-dg-bell-meta">
                {n.name} at {time(n.at)}
              </span>
            </span>
          </button>
        ))}
      </div>
      {(openPanel || alerts.log.length > 0) && <MenuSeparator />}
      {openPanel && <MenuItem onSelect={openPanel}>Open alerts…</MenuItem>}
      {alerts.log.length > 0 && <MenuItem onSelect={() => alerts.clear()}>Clear the log</MenuItem>}
    </>
  );
}
