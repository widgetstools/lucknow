import type { Column, GridApi } from 'ag-grid-community';
import { columnList, templateIdFor } from '@widgetstools/grid-config';
import { Fragment, memo, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { useDataGrid } from '../context';
import {
  DEFAULT_FONT_SIZE,
  MAX_DECIMALS,
  type CellAlign,
  type ColumnFormat,
  type NumberStyle,
  type TextFormat,
} from '../format';
import { autoFormat, BORDERS, DATE_FORMATS, FILL_COLORS, FONT_SIZES, NUMBER_STYLES, TEMPLATES, TEXT_COLORS, type Swatch } from '../formatPresets';
import { canGroup, groupColumns, selectedColumns } from '../groups';
import { Icons } from '../icons';
import { useGridState } from '../useGridState';
import { MenuItem, MenuLabel, MenuSeparator, ToolbarMenu } from './Menu';
import { cx, ToolbarButton, ToolbarGroup, ToolbarSeparator } from './Toolbar';

type Target = 'cells' | 'header';

const DEFAULT_DECIMALS = 2;

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const UNDO_KEYS = MAC ? '⌘Z' : 'Ctrl+Z';
const REDO_KEYS = MAC ? '⇧⌘Z' : 'Ctrl+Y';
/** How long the undo notice stays after a bulk change. */
const NOTICE_MS = 5000;

/** True when the column holds numbers, judged by its data type or, failing that, its first value. */
function isNumeric(api: GridApi, column: Column): boolean {
  const def = column.getColDef();
  if (def.cellDataType === 'number') return true;
  if (typeof def.cellDataType === 'string' && def.cellDataType !== 'number') return false;
  const type = def.type;
  if (type === 'numericColumn' || (Array.isArray(type) && type.includes('numericColumn'))) return true;
  const node = api.getDisplayedRowAtIndex(0);
  return !!node && typeof api.getCellValue({ rowNode: node, colKey: column }) === 'number';
}

/** A toolbar control showing an icon with a color bar under it, as in spreadsheet apps. */
function ColorIcon({ icon, color, empty }: { icon: ReactNode; color: string | undefined; empty: 'current' | 'none' }) {
  return (
    <span className="wt-dg-color-icon">
      {icon}
      <span className={cx('wt-dg-color-bar', !color && `is-${empty}`)} style={color ? { background: color } : undefined} />
    </span>
  );
}

function SwatchItems({ swatches, value, onPick }: { swatches: Swatch[]; value: string | undefined; onPick: (v: string | undefined) => void }) {
  return (
    <>
      {swatches.map((s) => (
        <MenuItem key={s.label} checked={s.value === value} onSelect={() => onPick(s.value)}>
          <span className={cx('wt-dg-swatch', !s.value && 'is-none')} style={s.value ? { background: s.value } : undefined} />
          {s.label}
        </MenuItem>
      ))}
    </>
  );
}

/** Keeps track of whether a scrolling row can scroll further left or right. */
function useScrollEdges(track: RefObject<HTMLDivElement | null>) {
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [track]);
  return edges;
}

/** Says what a bulk change did, with a way to take it back; leaves on its own after a few seconds. */
function UndoNotice({ label, onUndo, onClose }: { label: string; onUndo: () => void; onClose: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [label, onClose]);
  return (
    <div className="wt-dg-notice" role="status">
      <span className="wt-dg-notice-text">{label}</span>
      <button type="button" className="wt-dg-notice-undo" onClick={onUndo}>
        Undo <kbd>{UNDO_KEYS}</kbd>
      </button>
    </div>
  );
}

/**
 * Formatting for the selected columns (the columns of the selected cells, or of the focused cell):
 * text style, alignment, font size, text and fill color, borders, number format and decimals,
 * templates, auto-format, a format painter and sign colors. Styles the cells or, switched to
 * Header, the column headers.
 *
 * Every action is one operation on the grid's layout, so each is one undo step (⌘Z / ⇧⌘Z while the
 * toolbar has focus). Formats reach the grid as scoped CSS, or as a cell refresh of the changed
 * columns for number formats; nothing here renders the grid.
 */
export const FormatToolbar = memo(function FormatToolbar() {
  const { api, formats, openInspector } = useDataGrid();
  const columns = useGridState(api, ['cellFocused', 'cellSelectionChanged', 'displayedColumnsChanged'], selectedColumns, [] as Column[]);
  useSyncExternalStore(formats.subscribe, formats.getVersion);
  const [target, setTarget] = useState<Target>('cells');
  // The format picked up by the format painter, waiting for the next column.
  const [painter, setPainter] = useState<{ from: string; format: ColumnFormat | undefined } | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(track);
  // The last bulk change, offered for undo.
  const [notice, setNotice] = useState<string | null>(null);
  const history = formats.layout;

  const ids = columns.map((c) => c.getColId());
  const first = ids[0] ?? null;
  const format: ColumnFormat = formats.get(first) ?? {};
  const text: TextFormat = target === 'cells' ? format : (format.header ?? {});
  const none = ids.length === 0;
  const numeric = !!api && target === 'cells' && columns.some((c) => isNumeric(api, c));
  const numbersOff = none || !numeric;

  // Format painter: apply the picked-up format to the next columns selected.
  const targetKey = ids.join('\u0000');
  useEffect(() => {
    if (!painter || !targetKey) return;
    const next = targetKey.split('\u0000').filter((id) => id !== painter.from);
    if (!next.length) return;
    formats.apply({ op: 'format.set', columns: next, format: painter.format ?? null }, `Paint format onto ${columnList(next, history)}`);
    setPainter(null);
  }, [targetKey, painter, formats, history]);

  /** Runs a change to many columns and offers to undo it. */
  const bulk = (change: () => void) => {
    const before = history.version;
    change();
    if (history.version !== before) setNotice(history.undoLabel ?? null);
  };
  const undo = () => {
    history.undo();
    setNotice(null);
  };
  const redo = () => history.redo();
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.metaKey);
    if (key !== 'z' && !isRedo) return;
    e.preventDefault();
    if (isRedo) redo();
    else undo();
  };
  const listOf = (cols: string[]) => columnList(cols, history);

  const setText = (patch: Partial<TextFormat>) => (target === 'cells' ? formats.update(ids, patch) : formats.updateHeader(ids, patch));
  const setNumber = (patch: Omit<Partial<ColumnFormat>, 'header'>) => formats.update(ids, patch);
  const toggle = (key: 'bold' | 'italic' | 'underline') => setText({ [key]: !text[key] });
  const align = (a: CellAlign) => setText({ align: text.align === a ? undefined : a });
  const style = (s: NumberStyle) => setNumber({ numberStyle: format.numberStyle === s ? undefined : s });
  const decimals = format.decimals ?? DEFAULT_DECIMALS;
  const numberStyle = NUMBER_STYLES.find((s) => s.value === format.numberStyle) ?? NUMBER_STYLES[0];
  const dateFormat = format.code ? DATE_FORMATS.find((d) => d.code === format.code) : undefined;
  // Templates stacked on the first column, and the ones the layout saved.
  const layout = history.layout;
  const stacked = (first && layout.columns[first]?.templates) || [];
  const saved = Object.entries(layout.templates ?? {});
  const onAll = (id: string) => ids.every((c) => layout.columns[c]?.templates?.includes(id));
  const stack = (id: string, name: string) =>
    bulk(() =>
      onAll(id)
        ? formats.apply({ op: 'format.removeTemplate', columns: ids, template: id }, `${name} template off ${listOf(ids)}`)
        : formats.apply({ op: 'format.addTemplate', columns: ids, template: id }, `${name} template on ${listOf(ids)}`),
    );

  const name = api && columns[0] ? api.getDisplayNameForColumn(columns[0], 'header') : null;
  const scroll = (dir: number) => {
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.6), behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <div role="toolbar" aria-label="Format toolbar" data-toolbar="format" className="wt-dg-toolbar wt-dg-fmt" onKeyDown={onKeyDown}>
      <button
        type="button"
        className="wt-dg-scroll"
        aria-label="Scroll format toolbar left"
        title="Scroll left"
        disabled={!edges.left}
        onClick={() => scroll(-1)}
      >
        <Icons.chevronLeft />
      </button>

      <div ref={track} className="wt-dg-fmt-track">
        <div className="wt-dg-fmt-row">
          <ToolbarGroup label="Target">
            <ToolbarButton
              label={target === 'cells' ? 'Cells' : 'Header'}
              title={target === 'cells' ? 'Formatting cells. Switch to the column header' : 'Formatting the header. Switch to cells'}
              icon={target === 'cells' ? <Icons.table /> : <Icons.header />}
              onClick={() => setTarget((t) => (t === 'cells' ? 'header' : 'cells'))}
            />
            <span className={cx('wt-dg-box', none && 'is-muted')} title={`${ids.length} column${ids.length === 1 ? '' : 's'} selected`}>
              <Icons.pointer />
              <span aria-label="Selected columns">{ids.length}</span>
            </span>
            <span className={cx('wt-dg-box', 'wt-dg-colname', none && 'is-muted')} aria-live="polite">
              {name ? (
                <>
                  <strong>{name}</strong>
                  {ids.length > 1 && <span className="wt-dg-muted"> +{ids.length - 1}</span>}
                </>
              ) : (
                'Select cells'
              )}
            </span>
          </ToolbarGroup>

          <ToolbarSeparator />
          <ToolbarGroup label="Text style">
            <ToolbarButton label="Bold" showLabel={false} icon={<Icons.bold />} pressed={!!text.bold} disabled={none} onClick={() => toggle('bold')} />
            <ToolbarButton label="Italic" showLabel={false} icon={<Icons.italic />} pressed={!!text.italic} disabled={none} onClick={() => toggle('italic')} />
            <ToolbarButton label="Underline" showLabel={false} icon={<Icons.underline />} pressed={!!text.underline} disabled={none} onClick={() => toggle('underline')} />
          </ToolbarGroup>

          <ToolbarSeparator />
          <ToolbarGroup label="Alignment">
            <ToolbarButton label="Align left" showLabel={false} icon={<Icons.alignLeft />} pressed={text.align === 'left'} disabled={none} onClick={() => align('left')} />
            <ToolbarButton label="Align center" showLabel={false} icon={<Icons.alignCenter />} pressed={text.align === 'center'} disabled={none} onClick={() => align('center')} />
            <ToolbarButton label="Align right" showLabel={false} icon={<Icons.alignRight />} pressed={text.align === 'right'} disabled={none} onClick={() => align('right')} />
            <ToolbarMenu
              label={`Font size ${text.fontSize ?? DEFAULT_FONT_SIZE}`}
              title={`Font size: ${text.fontSize ?? `${DEFAULT_FONT_SIZE} (default)`}`}
              trigger={<span className={cx('wt-dg-num', !text.fontSize && 'wt-dg-muted')}>{text.fontSize ?? DEFAULT_FONT_SIZE}</span>}
              active={!!text.fontSize}
              disabled={none}
            >
              {(close) => (
                <>
                  <MenuItem checked={!text.fontSize} onSelect={() => (setText({ fontSize: undefined }), close())} hint={DEFAULT_FONT_SIZE}>
                    Default
                  </MenuItem>
                  <MenuSeparator />
                  {FONT_SIZES.map((size) => (
                    <MenuItem key={size} checked={text.fontSize === size} onSelect={() => (setText({ fontSize: size }), close())}>
                      <span style={{ fontSize: size }}>{size}</span>
                    </MenuItem>
                  ))}
                </>
              )}
            </ToolbarMenu>
          </ToolbarGroup>

          <ToolbarSeparator />
          <ToolbarGroup label="Colors and borders">
            <ToolbarMenu
              label="Text color"
              trigger={<ColorIcon icon={<Icons.textColor />} color={text.color} empty="current" />}
              active={!!text.color}
              disabled={none}
            >
              {(close) => <SwatchItems swatches={TEXT_COLORS} value={text.color} onPick={(color) => (setText({ color }), close())} />}
            </ToolbarMenu>
            <ToolbarMenu
              label="Fill color"
              trigger={<ColorIcon icon={<Icons.fill />} color={text.background} empty="none" />}
              active={!!text.background}
              disabled={none}
            >
              {(close) => <SwatchItems swatches={FILL_COLORS} value={text.background} onPick={(background) => (setText({ background }), close())} />}
            </ToolbarMenu>
            <ToolbarMenu label="Borders" trigger={<Icons.border />} active={!!text.border} disabled={none}>
              {(close) => (
                <>
                  {BORDERS.map((b) => (
                    <MenuItem key={b.label} checked={text.border === b.value} onSelect={() => (setText({ border: b.value }), close())}>
                      {b.label}
                    </MenuItem>
                  ))}
                </>
              )}
            </ToolbarMenu>
          </ToolbarGroup>

          <ToolbarSeparator />
          <ToolbarGroup label="Number format">
            <ToolbarButton label="Currency" showLabel={false} icon={<Icons.dollar />} pressed={format.numberStyle === 'currency'} disabled={numbersOff} onClick={() => style('currency')} />
            <ToolbarButton label="Percent" showLabel={false} icon={<Icons.percent />} pressed={format.numberStyle === 'percent'} disabled={numbersOff} onClick={() => style('percent')} />
            <ToolbarButton
              label="Thousands separator"
              showLabel={false}
              icon={<Icons.hash />}
              pressed={!!format.thousands}
              disabled={numbersOff}
              onClick={() => setNumber({ thousands: !format.thousands })}
            />
            <ToolbarMenu
              label={`Number format ${format.code ? (dateFormat ? 'DATE' : 'CODE') : numberStyle.short}`}
              title={`Number format: ${format.code ? (dateFormat ? `${dateFormat.group} ${dateFormat.label}` : format.code) : numberStyle.label}`}
              className="wt-dg-numfmt"
              trigger={
                <>
                  <span className="wt-dg-muted" aria-hidden="true">
                    #
                  </span>
                  <span className="wt-dg-mono">{format.code ? (dateFormat ? 'DATE' : 'CODE') : numberStyle.short}</span>
                </>
              }
              active={format.numberStyle != null || !!format.code}
              disabled={none || target !== 'cells'}
            >
              {(close) => (
                <>
                  {numeric && <MenuLabel>Numbers</MenuLabel>}
                  {numeric &&
                    NUMBER_STYLES.map((s) => (
                      <MenuItem key={s.label} checked={!format.code && format.numberStyle === s.value} hint={s.example} onSelect={() => (setNumber({ numberStyle: s.value, code: undefined }), close())}>
                        {s.label}
                      </MenuItem>
                    ))}
                  {(['Date', 'Date and time', 'Time'] as const).map((group) => (
                    <Fragment key={group}>
                      <MenuSeparator />
                      <MenuLabel>{group}</MenuLabel>
                      {DATE_FORMATS.filter((d) => d.group === group).map((d) => (
                        <MenuItem key={d.code} checked={format.code === d.code} hint={<span className="wt-dg-mono">{d.code}</span>} onSelect={() => (setNumber({ code: d.code }), close())}>
                          {d.label}
                        </MenuItem>
                      ))}
                    </Fragment>
                  ))}
                  {format.code && (
                    <>
                      <MenuSeparator />
                      <MenuItem onSelect={() => (setNumber({ code: undefined }), close())}>Clear {dateFormat ? 'date' : 'code'} format</MenuItem>
                    </>
                  )}
                </>
              )}
            </ToolbarMenu>
            <ToolbarButton
              label="Fewer decimal places"
              showLabel={false}
              icon={<Icons.decimalsLess />}
              disabled={numbersOff || format.decimals === 0 || format.numberStyle === 'tick32'}
              onClick={() => setNumber({ decimals: Math.max(0, decimals - 1) })}
            />
            <ToolbarButton
              label="More decimal places"
              showLabel={false}
              icon={<Icons.decimalsMore />}
              disabled={numbersOff || format.decimals === MAX_DECIMALS || format.numberStyle === 'tick32'}
              onClick={() => setNumber({ decimals: Math.min(MAX_DECIMALS, format.decimals == null ? decimals : decimals + 1) })}
            />
          </ToolbarGroup>

          <ToolbarSeparator />
          <ToolbarGroup label="Presets">
            <ToolbarMenu label="Templates" trigger={<><Icons.layers /><span>Templates</span></>} disabled={none}>
              {(close) => (
                <>
                  <MenuLabel>Stack on {ids.length > 1 ? `${ids.length} columns` : (name ?? 'column')}</MenuLabel>
                  {TEMPLATES.map((t) => (
                    <MenuItem key={t.id} checked={stacked.includes(t.id)} hint={t.description} onSelect={() => (stack(t.id, t.label), close())}>
                      {t.label}
                    </MenuItem>
                  ))}
                  {saved.length > 0 && <MenuSeparator />}
                  {saved.length > 0 && <MenuLabel>Saved</MenuLabel>}
                  {saved.map(([id, t]) => (
                    <MenuItem key={id} checked={stacked.includes(id)} onSelect={() => (stack(id, t.name), close())}>
                      {t.name}
                    </MenuItem>
                  ))}
                  <MenuSeparator />
                  <SaveTemplate
                    onSave={(label) => {
                      const id = templateIdFor(layout, label);
                      formats.apply({ op: 'template.save', id, name: label, format: format }, `Save template “${label}”`);
                      close();
                    }}
                  />
                </>
              )}
            </ToolbarMenu>
            <ToolbarButton
              label="Auto"
              title="Format from the data: numbers right-aligned with their decimals, text left-aligned"
              icon={<Icons.wand />}
              disabled={none || !api}
              onClick={() =>
                api &&
                bulk(() =>
                  formats.apply(
                    columns.map((c) => ({ op: 'format.update' as const, columns: [c.getColId()], patch: autoFormat(api, c) })),
                    `Auto format ${listOf(ids)}`,
                  ),
                )
              }
            />
          </ToolbarGroup>

          <ToolbarSeparator />
          <ToolbarGroup label="Tools">
            <ToolbarButton
              label="Format painter"
              showLabel={false}
              title={painter ? 'Select the columns to paint (click again to cancel)' : 'Copy this format, then select columns to paint it on'}
              icon={<Icons.brush />}
              pressed={!!painter}
              disabled={none && !painter}
              onClick={() => setPainter((p) => (p ? null : first ? { from: first, format: formats.get(first) } : null))}
            />
            <ToolbarButton
              label="Color by sign"
              showLabel={false}
              title="Color numbers by sign: positive green, negative red"
              icon={<Icons.func />}
              pressed={!!format.signColors}
              disabled={numbersOff}
              onClick={() => setNumber({ signColors: !format.signColors })}
            />
            <ToolbarButton
              label="Group"
              showLabel={false}
              title={
                canGroup(history.layout, ids)
                  ? `Group ${listOf(ids)} under one header`
                  : ids.length > 1
                    ? 'These columns are already a group'
                    : 'Select cells in two or more columns to group them'
              }
              icon={<Icons.group />}
              disabled={!canGroup(history.layout, ids)}
              onClick={() => {
                const group = groupColumns(history, ids);
                openInspector?.(ids[0], { group });
              }}
            />
            <ToolbarButton
              label="Column"
              title="Open the column menu: pin, size, sort, group"
              icon={<Icons.sliders />}
              disabled={none || !api}
              onClick={() => first && api?.showColumnMenu(first)}
            />
          </ToolbarGroup>
        </div>
      </div>

      <button
        type="button"
        className="wt-dg-scroll"
        aria-label="Scroll format toolbar right"
        title="Scroll right"
        disabled={!edges.right}
        onClick={() => scroll(1)}
      >
        <Icons.chevronRight />
      </button>
      <ToolbarSeparator />
      <ToolbarButton
        label="Undo format change"
        showLabel={false}
        icon={<Icons.undo />}
        disabled={!history.canUndo}
        title={history.canUndo ? `Undo “${history.undoLabel}” (${UNDO_KEYS})` : 'Nothing to undo'}
        onClick={undo}
      />
      <ToolbarButton
        label="Redo format change"
        showLabel={false}
        icon={<Icons.redo />}
        disabled={!history.canRedo}
        title={history.canRedo ? `Redo “${history.redoLabel}” (${REDO_KEYS})` : 'Nothing to redo'}
        onClick={redo}
      />
      <ToolbarMenu label="More formatting" trigger={<Icons.more />} caret={false} className="wt-dg-more">
        {(close) => (
          <>
            <MenuItem disabled={none || !format.header} onSelect={() => (formats.clearHeader(ids), close())}>
              Clear header format
            </MenuItem>
            <MenuItem disabled={none} onSelect={() => (bulk(() => formats.clear(ids)), close())}>
              Clear format{ids.length > 1 ? ` (${ids.length} columns)` : ''}
            </MenuItem>
            <MenuItem
              disabled={none || !api}
              onSelect={() => {
                const others = api?.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => id !== first) ?? [];
                if (first && others.length) {
                  bulk(() => formats.apply({ op: 'format.set', columns: others, format: formats.get(first) ?? null }, `Copy ${name ?? first} format to all columns`));
                }
                close();
              }}
            >
              Copy format to all columns
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={() => (bulk(() => formats.clearAll()), close())}>
              Clear all formats
            </MenuItem>
          </>
        )}
      </ToolbarMenu>
      {notice && <UndoNotice label={notice} onUndo={undo} onClose={() => setNotice(null)} />}
    </div>
  );
});

/** A name field that saves the column's look as a template. */
function SaveTemplate({ onSave }: { onSave: (name: string) => void }) {
  const [name, setName] = useState('');
  const save = () => name.trim() && onSave(name.trim().slice(0, 100));
  return (
    <div className="wt-dg-menu-form">
      <input
        aria-label="New template name"
        placeholder="Save this look as…"
        value={name}
        maxLength={100}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save())}
      />
      <button type="button" disabled={!name.trim()} onClick={save}>
        Save
      </button>
    </div>
  );
}
