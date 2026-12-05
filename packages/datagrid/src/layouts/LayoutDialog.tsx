import { diffLayouts, layoutFileName, type Layout, type LayoutDifference } from '@widgetstools/grid-config';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

import { Icons } from '../icons';
import { cx } from '../toolbars/Toolbar';
import type { ImportChoice, ImportItem, LayoutSession } from './session';

export type LayoutDialogTab = 'history' | 'import' | 'export';

const time = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** "just now", "5 minutes ago", "yesterday", "4 Nov". */
export function ago(ms: number, now = Date.now()): string {
  const minutes = Math.round((now - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return time.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return time.format(-hours, 'hour');
  if (hours < 48) return time.format(-1, 'day');
  return day.format(ms);
}

const TABBABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Tab from the last control goes to the first, and Shift+Tab from the first to the last. A modal
 * `<dialog>` keeps focus off the page behind it, but Tab still walks out to the browser's own UI.
 */
function wrapTab(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return;
  const at = document.activeElement;
  if (e.shiftKey ? at === first || !e.currentTarget.contains(at) : at === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/** A modal dialog on the native `<dialog>` element: Tab stays inside, Escape and a click outside close it. */
function Dialog({
  title,
  description,
  onClose,
  footer,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el || el.open) return;
    // Taken away rather than closed, the dialog gives focus back itself: to what had it before, or
    // to the layout button when that was an item in its menu, which has closed.
    const active = document.activeElement as HTMLElement | null;
    const before = !active || active === document.body || active.closest('[role="menu"]') ? el.closest('.wt-dg-layout')?.querySelector<HTMLElement>('button.wt-dg-layout-trigger') : active;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    return () => {
      if (before?.isConnected) requestAnimationFrame(() => before.focus());
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={cx('wt-dg-dialog', className)}
      aria-labelledby={titleId}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onKeyDown={wrapTab}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="wt-dg-dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p className="wt-dg-muted">{description}</p>}
        </div>
        <button type="button" className="wt-dg-button is-icon" aria-label="Close" onClick={onClose}>
          <Icons.close />
        </button>
      </div>
      {children}
      {footer && <div className="wt-dg-dialog-foot">{footer}</div>}
    </dialog>
  );
}

const button = (primary?: boolean, danger?: boolean) => cx('wt-dg-button', 'is-boxed', primary && 'is-primary', danger && 'is-danger');

export function SaveAsDialog({ initial, onSave, onClose }: { initial: string; onSave: (name: string) => Promise<unknown>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    void onSave(name.trim()).finally(() => setBusy(false));
  };
  return (
    <Dialog title="Save as a new layout" description="Saved in this browser with your changes. Export it to share." onClose={onClose}>
      <form className="wt-dg-dialog-body" onSubmit={submit}>
        <label className="wt-dg-field">
          <span>Name</span>
          <input autoFocus value={name} maxLength={100} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        <div className="wt-dg-dialog-actions">
          <button type="button" className={button()} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={button(true)} disabled={!name.trim() || busy}>
            Save layout
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function ConfirmDialog(props: { title: string; description: string; action: string; onConfirm: () => unknown; onClose: () => void }) {
  return (
    <Dialog
      title={props.title}
      description={props.description}
      onClose={props.onClose}
      footer={
        <>
          <button type="button" className={button()} onClick={props.onClose}>
            Cancel
          </button>
          <button type="button" className={button(false, true)} onClick={() => void props.onConfirm()}>
            {props.action}
          </button>
        </>
      }
    />
  );
}

const KIND_LABEL = { added: 'Added', changed: 'Changed', removed: 'Removed' } as const;

/** A change list, the same in history and import. */
function Changes({ items, empty }: { items: LayoutDifference[]; empty: string }) {
  if (!items.length) return <p className="wt-dg-muted wt-dg-changes-empty">{empty}</p>;
  return (
    <ul className="wt-dg-changes">
      {items.map((d, i) => (
        <li key={i}>
          <span className={cx('wt-dg-kind', `is-${d.kind}`)}>{KIND_LABEL[d.kind]}</span>
          <span>
            <b>{d.subject}</b>
            {d.detail && <span className="wt-dg-muted"> {d.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** History, import and export share one dialog and one change list. */
export function LayoutDialog({ session, tab: initialTab, onClose }: { session: LayoutSession; tab: LayoutDialogTab; onClose: () => void }) {
  useSyncExternalStore(session.subscribe, session.getVersion);
  const [tab, setTab] = useState(initialTab);
  const current = session.current;
  const where = current?.scope === 'global' ? 'Global layout from seed.json, read-only.' : 'Saved in this browser. Export it to share.';
  const tabs: [LayoutDialogTab, string][] = [
    ['history', 'History'],
    ['import', 'Import'],
    ['export', 'Export'],
  ];
  return (
    <Dialog title={current?.name ?? 'Layouts'} description={where} onClose={onClose} className="is-wide">
      <div role="tablist" aria-label="Layout tools" className="wt-dg-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={cx('wt-dg-tab', tab === id && 'is-active')} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="wt-dg-dialog-body">
        {tab === 'history' && <HistoryTab session={session} />}
        {tab === 'import' && <ImportTab session={session} onDone={onClose} />}
        {tab === 'export' && <ExportTab session={session} />}
      </div>
    </Dialog>
  );
}

function HistoryTab({ session }: { session: LayoutSession }) {
  const [versions, setVersions] = useState<{ version: number; savedAt: number; layout: Layout }[]>([]);
  const [selected, setSelected] = useState<number | 'draft'>('draft');
  const version = useSyncExternalStore(session.subscribe, session.getVersion);
  useEffect(() => {
    let live = true;
    void session.versions().then((v) => live && setVersions(v));
    return () => {
      live = false;
    };
  }, [session, version]);

  const pending = session.pendingChanges();
  const picked = selected === 'draft' ? null : versions.find((v) => v.version === selected);
  const differences = picked ? diffLayouts(picked.layout, session.draftLayout(), session.controller) : pending;

  if (session.current?.scope === 'global') {
    return <p className="wt-dg-muted">Global layouts change in the repository's seed.json. Save a copy to keep your own versions.</p>;
  }
  return (
    <div className="wt-dg-history">
      <div className="wt-dg-versions" role="listbox" aria-label="Versions">
        <button type="button" role="option" aria-selected={selected === 'draft'} onClick={() => setSelected('draft')}>
          <b>Unsaved draft</b>
          <span className="wt-dg-muted">{pending.length ? `${pending.length} change${pending.length === 1 ? '' : 's'}` : 'no changes'}</span>
        </button>
        {versions.map((v) => (
          <button key={v.version} type="button" role="option" aria-selected={selected === v.version} onClick={() => setSelected(v.version)}>
            <b className="wt-dg-mono">v{v.version}</b>
            <span className="wt-dg-muted">{ago(v.savedAt)}</span>
          </button>
        ))}
      </div>
      <div className="wt-dg-history-detail">
        <div className="wt-dg-history-head">
          <b>{picked ? `v${picked.version} compared with the draft` : 'Changes since the last save'}</b>
          {picked && (
            <button type="button" className={button(true)} onClick={() => void session.restore(picked.version).then(() => setSelected('draft'))}>
              Restore v{picked.version}
            </button>
          )}
        </div>
        <Changes items={differences} empty={picked ? 'Same as the draft.' : 'Nothing to save.'} />
        <p className="wt-dg-muted wt-dg-hint">Saved versions never change. Restoring makes a new draft, so nothing is lost.</p>
      </div>
    </div>
  );
}

function ImportTab({ session, onDone }: { session: LayoutSession; onDone: () => void }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [choices, setChoices] = useState<ImportChoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const read = async (file: File) => {
    setError(null);
    setItems([]);
    setFileName(file.name);
    try {
      const { items: found } = session.previewImport(await file.text());
      setItems(await session.describeImport(found));
      setChoices(found.map(() => 'copy'));
    } catch (e) {
      const issues = (e as { issues?: { path: PropertyKey[]; message: string }[] }).issues;
      setError(issues ? `This file does not match the layout format: ${issues[0]!.path.join('.')} ${issues[0]!.message}` : (e as Error).message);
    }
  };
  const count = choices.filter((c) => c !== 'skip').length;
  const choose = (i: number, c: ImportChoice) => setChoices((all) => all.map((x, j) => (j === i ? c : x)));

  return (
    <div className="wt-dg-import">
      <div className="wt-dg-file">
        <Icons.download />
        <span>{fileName ?? 'Choose a .gridlayout.json file exported from this grid.'}</span>
        <button type="button" className={button()} onClick={() => input.current?.click()}>
          {fileName ? 'Choose another file' : 'Choose file'}
        </button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
      </div>
      {error && (
        <p role="alert" className="wt-dg-error">
          {error}
        </p>
      )}
      {items.map((item, i) => (
        <div key={i} className="wt-dg-import-item">
          <label className="wt-dg-check">
            <input type="checkbox" checked={choices[i] !== 'skip'} onChange={(e) => choose(i, e.target.checked ? 'copy' : 'skip')} />
            <b>{item.entry.name}</b>
            {item.existing ? <span className="wt-dg-kind is-changed">name in use</span> : <span className="wt-dg-kind is-added">new</span>}
          </label>
          {item.existing && choices[i] !== 'skip' && (
            <div className="wt-dg-radios" role="radiogroup" aria-label={`How to import ${item.entry.name}`}>
              <label>
                <input type="radio" checked={choices[i] === 'copy'} onChange={() => choose(i, 'copy')} /> Import as a copy
              </label>
              <label>
                <input type="radio" checked={choices[i] === 'version'} onChange={() => choose(i, 'version')} /> Save as a new version of mine
              </label>
            </div>
          )}
          <Changes items={item.differences} empty="No changes from yours." />
        </div>
      ))}
      {items.length > 0 && (
        <div className="wt-dg-dialog-actions">
          <button type="button" className={button(true)} disabled={!count} onClick={() => void session.applyImport(items, choices).then(onDone)}>
            Import {count} layout{count === 1 ? '' : 's'}
          </button>
        </div>
      )}
    </div>
  );
}

function ExportTab({ session }: { session: LayoutSession }) {
  const [ids, setIds] = useState<string[]>(() => (session.current ? [session.current.id] : []));
  const [withHistory, setWithHistory] = useState(false);
  const [copied, setCopied] = useState(false);
  const toggle = (id: string) => setIds((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));

  const build = async () => JSON.stringify(await session.exportFile(ids, withHistory), null, 2);
  const download = async () => {
    const one = ids.length === 1 ? session.entries.find((e) => e.id === ids[0]) : undefined;
    const url = URL.createObjectURL(new Blob([await build()], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: layoutFileName(one?.name ?? session.grid) });
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(await build());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="wt-dg-export">
      <fieldset>
        <legend>Layouts</legend>
        {session.entries.map((e) => (
          <label key={e.id} className="wt-dg-check">
            <input type="checkbox" checked={ids.includes(e.id)} onChange={() => toggle(e.id)} />
            {e.name}
            {e.scope === 'global' && <span className="wt-dg-muted">global</span>}
          </label>
        ))}
      </fieldset>
      <label className="wt-dg-check">
        <input type="checkbox" role="switch" checked={withHistory} onChange={(e) => setWithHistory(e.target.checked)} />
        Include earlier versions
      </label>
      <div className="wt-dg-dialog-actions">
        <button type="button" className={button()} disabled={!ids.length} onClick={() => void copy()} aria-live="polite">
          {copied ? 'Copied' : 'Copy to clipboard'}
        </button>
        <button type="button" className={button(true)} disabled={!ids.length} onClick={() => void download()}>
          Download {ids.length === 1 ? layoutFileName(session.entries.find((e) => e.id === ids[0])?.name ?? '') : `${ids.length} layouts`}
        </button>
      </div>
    </div>
  );
}
