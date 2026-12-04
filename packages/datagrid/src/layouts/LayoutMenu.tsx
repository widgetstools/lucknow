import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useDataGrid } from '../context';
import { Icons } from '../icons';
import { MenuItem, MenuLabel, MenuSeparator, ToolbarMenu } from '../toolbars/Menu';
import { ToolbarButton } from '../toolbars/Toolbar';
import { ago, ConfirmDialog, LayoutDialog, SaveAsDialog, type LayoutDialogTab } from './LayoutDialog';
import type { LayoutEntry, LayoutSession } from './session';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const SAVE_KEYS = MAC ? '⌘S' : 'Ctrl+S';

/**
 * The layout menu in the main toolbar: the layout's name and version with a dot for unsaved
 * changes, Save and Discard while there are some, and a menu of global, personal and shared
 * layouts. Renders nothing for a grid without a `gridId`.
 */
export function LayoutMenu() {
  const { layouts } = useDataGrid();
  return layouts ? <LayoutControls session={layouts} /> : null;
}

function LayoutControls({ session }: { session: LayoutSession }) {
  useSyncExternalStore(session.subscribe, session.getVersion);
  const [dialog, setDialog] = useState<'saveAs' | 'delete' | LayoutDialogTab | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const current = session.current;
  const isGlobal = current?.scope === 'global';
  const changes = session.dirty ? session.pendingChanges().length : 0;

  const save = () => (session.canSave ? void session.save() : setDialog('saveAs'));

  // ⌘S / Ctrl+S saves while focus is anywhere in this grid.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 's') return;
      const root = anchor.current?.closest('.wt-datagrid');
      if (!root || !root.contains(e.target as Node)) return;
      e.preventDefault();
      if (session.dirty || !current) save();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const groups: [string, LayoutEntry[]][] = [
    ['Global, for everyone', session.entries.filter((e) => e.scope === 'global')],
    ['My layouts', session.entries.filter((e) => e.scope === 'personal')],
    ['Shared with me', session.entries.filter((e) => e.scope === 'shared')],
  ];
  const hint = (e: LayoutEntry) => {
    const parts = [e.id === session.defaultId ? 'default' : null];
    if (e.scope === 'global') parts.push(`seed v${e.version}`);
    else if (e.scope === 'personal') parts.push(`v${e.version}${e.updatedAt ? `, ${ago(e.updatedAt)}` : ''}`);
    else parts.push(e.origin ?? 'imported');
    return parts.filter(Boolean).join(', ');
  };

  const name = current?.name ?? (session.ready ? 'No layout' : 'Layout');
  const status = session.dirty ? `${changes || 'Some'} unsaved change${changes === 1 ? '' : 's'}` : 'Saved';

  return (
    <span ref={anchor} className="wt-dg-layout">
      <ToolbarMenu
        label="Layout"
        title={`Layout: ${name}${current ? ` v${current.version}` : ''}. ${status}`}
        className="wt-dg-layout-trigger"
        trigger={
          <>
            {isGlobal ? <Icons.lock /> : <Icons.layout />}
            <span className="wt-dg-layout-name">{name}</span>
            {current && <span className="wt-dg-muted wt-dg-mono">v{current.version}</span>}
            {session.dirty && <span className="wt-dg-dirty" aria-hidden="true" />}
          </>
        }
      >
        {(close) => {
          const pick = (fn: () => unknown) => () => (close(), void fn());
          return (
            <>
              {groups.map(
                ([label, entries]) =>
                  entries.length > 0 && (
                    <div key={label} role="group" aria-label={label}>
                      <MenuLabel>{label}</MenuLabel>
                      {entries.map((e) => (
                        <MenuItem key={e.id} checked={e.id === current?.id} hint={hint(e)} onSelect={pick(() => session.open(e.id))}>
                          {e.name}
                        </MenuItem>
                      ))}
                    </div>
                  ),
              )}
              {session.entries.length > 0 && <MenuSeparator />}
              {session.store && (
                <>
                  <MenuItem disabled={!session.canSave} hint={SAVE_KEYS} onSelect={pick(() => session.save())}>
                    {current && !isGlobal ? `Save as v${current.version + 1}` : 'Save'}
                  </MenuItem>
                  <MenuItem onSelect={pick(() => setDialog('saveAs'))}>Save as a new layout…</MenuItem>
                  <MenuItem onSelect={pick(() => setDialog('history'))}>History, import and export…</MenuItem>
                  {current && (
                    <MenuItem
                      checked={session.defaultId === current.id}
                      onSelect={pick(() => session.setDefault(session.defaultId === current.id ? null : current.id))}
                    >
                      Use as my default
                    </MenuItem>
                  )}
                  {current && !isGlobal && (
                    <>
                      <MenuSeparator />
                      <MenuItem danger onSelect={pick(() => setDialog('delete'))}>
                        Delete layout
                      </MenuItem>
                    </>
                  )}
                </>
              )}
            </>
          );
        }}
      </ToolbarMenu>
      {session.dirty && (
        <>
          <span className="wt-dg-muted wt-dg-layout-status" aria-live="polite">
            {status}
          </span>
          <ToolbarButton
            label={isGlobal || !session.store ? 'Save as…' : `Save v${(current?.version ?? 0) + 1}`}
            title={isGlobal ? `Global layouts are read-only. Save your changes as a new layout (${SAVE_KEYS})` : `Save (${SAVE_KEYS})`}
            icon={<Icons.save />}
            variant="primary"
            disabled={!session.store}
            onClick={save}
          />
          <ToolbarButton label="Discard" title="Drop the unsaved changes" onClick={() => session.discard()} />
        </>
      )}
      {dialog === 'saveAs' && (
        <SaveAsDialog
          initial={current ? `${current.name} copy` : 'My layout'}
          onSave={(n) => session.saveAs(n).then(() => setDialog(null))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && current && (
        <ConfirmDialog
          title={`Delete “${current.name}”?`}
          description="Its saved versions go too. Export it first to keep a copy."
          action="Delete layout"
          onConfirm={() => session.remove(current.id).then(() => setDialog(null))}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog === 'history' || dialog === 'import' || dialog === 'export') && <LayoutDialog session={session} tab={dialog} onClose={() => setDialog(null)} />}
    </span>
  );
}
