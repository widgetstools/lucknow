import type { GridApi } from 'ag-grid-community';
import { useEffect, useState } from 'react';

import type { AlertCenter, AlertNotice } from './alerts';
import { Icons } from './icons';

/** How long a toast stays, by severity; critical ones stay until dismissed. */
const STAY_MS = { info: 5_000, warning: 8_000, critical: Infinity } as const;
const MAX = 4;
const SNOOZE_MS = 10 * 60_000;

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * The grid's toasts, over its bottom right corner: each alert that fires and each warning a check
 * raises on an edit, newest on top, as many as the center's toast limit lets through. "Show row" scrolls to the row and flashes it; "Snooze 10 min"
 * quiets that alert.
 */
export function Toasts({ center, api }: { center: AlertCenter; api: GridApi }) {
  const [shown, setShown] = useState<AlertNotice[]>([]);
  const dismiss = (id: number) => setShown((s) => s.filter((n) => n.id !== id));

  useEffect(() => {
    const unhear = center.onToast((n) => {
      setShown((s) => [n, ...s].slice(0, MAX));
      const stay = STAY_MS[n.severity];
      if (stay !== Infinity) setTimeout(() => dismiss(n.id), stay);
    });
    const unclear = center.subscribe((n) => !n && setShown([]));
    return () => (unhear(), unclear());
  }, [center]);

  if (!shown.length) return null;
  const showRow = (n: AlertNotice) => {
    const node = n.rowId ? api.getRowNode(n.rowId) : undefined;
    if (!node) return;
    api.ensureNodeVisible(node, 'middle');
    api.flashCells({ rowNodes: [node] });
  };
  return (
    <ol className="wt-dg-toasts" aria-label="Alerts">
      {shown.map((n) => (
        <li key={n.id} className={`wt-dg-toast is-${n.severity}`} role={n.severity === 'critical' ? 'alert' : 'status'}>
          <div className="wt-dg-toast-body">
            <p className="wt-dg-toast-message">{n.message}</p>
            <p className="wt-dg-toast-meta">
              {n.name} at {time(n.at)}
            </p>
            {(n.rowId || n.alertId) && (
              <div className="wt-dg-toast-actions">
                {n.rowId && api.getRowNode(n.rowId) && (
                  <button type="button" className="wt-dg-button" onClick={() => showRow(n)}>
                    Show row
                  </button>
                )}
                {n.alertId && (
                  <button type="button" className="wt-dg-button" onClick={() => (center.snooze(n.alertId!, SNOOZE_MS), dismiss(n.id))}>
                    Snooze 10 min
                  </button>
                )}
              </div>
            )}
          </div>
          <button type="button" className="wt-dg-button is-icon" aria-label="Dismiss" onClick={() => dismiss(n.id)}>
            <Icons.close />
          </button>
        </li>
      ))}
    </ol>
  );
}
