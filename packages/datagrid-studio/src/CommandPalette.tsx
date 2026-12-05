import { NUMBER_STYLES, type LayoutController, type Op } from '@widgetstools/grid-config';
import { OPTION_CATALOGUE, searchOptions } from '@widgetstools/grid-config/options';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { cn } from './lib/utils';
import type { InspectorColumn, StudioRequest } from './types';

/** Something the grid itself can do now: autosize, export, turn editing on. */
export interface PaletteAction {
  id: string;
  label: string;
  /** More words to find it by. */
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  controller: LayoutController;
  columns: readonly InspectorColumn[];
  /** The focused cell's column: its actions come first. */
  colId?: string;
  /** The grid's own actions. */
  actions: readonly PaletteAction[];
  /** Opens the studio on a column, or on rules, alerts, a calculated column or an option. */
  onOpen: (colId?: string, request?: StudioRequest) => void;
  /** Which studio panels the grid has. */
  panels: { rules: boolean; alerts: boolean; options: boolean };
  /** Sends the words typed to the assistant, when the grid has one: always the last result. */
  onAsk?: (prompt: string) => void;
  onClose: () => void;
}

type Group = 'Do it now' | 'Open' | 'Grid option' | 'Ask';
interface Item {
  id: string;
  group: Group;
  label: string;
  hint?: string;
  keywords: string;
  shortcut?: string;
  /** The column it is about, so the focused one's come first. */
  col?: string;
  run: () => void;
}
const LIMIT: Record<Group, number> = { 'Do it now': 8, Open: 6, 'Grid option': 8, Ask: 1 };
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** A column as the grid shows it: its label from the layout, found by its own name too. */
const shownAs = (controller: LayoutController, c: InspectorColumn): InspectorColumn => ({ ...c, name: controller.layout.columns[c.id]?.header?.label ?? c.name });

/** One column's layout actions: the same operations as the inspector's controls. */
function columnItems(controller: LayoutController, own: InspectorColumn): Item[] {
  const c = shownAs(controller, own);
  const ids = [c.id];
  const apply = (op: Op) => () => void controller.apply(op);
  const format = controller.layout.columns[c.id]?.format;
  const item = (id: string, label: string, run: () => void, keywords = ''): Item => ({
    id: `${c.id}:${id}`,
    group: 'Do it now',
    label,
    keywords: `${keywords} ${own.name} ${c.id} column`,
    col: c.id,
    run,
  });
  const toggle = (key: 'bold' | 'italic' | 'underline') =>
    item(
      key,
      format?.[key] ? `Remove ${key} from ${c.name}` : `${key[0]!.toUpperCase()}${key.slice(1)} ${c.name}`,
      apply({ op: 'format.update', columns: ids, patch: { [key]: format?.[key] ? null : true } }),
      'cells text style',
    );
  const items = [toggle('bold'), toggle('italic'), toggle('underline')];
  const aligns = ['left', 'center', 'right'] as const;
  for (const align of aligns) items.push(item(`align-${align}`, `Align ${c.name} ${align}`, apply({ op: 'format.update', columns: ids, patch: { align } }), 'cells alignment'));
  for (const align of aligns) items.push(item(`header-${align}`, `Align ${c.name} header ${align}`, apply({ op: 'format.updateHeader', columns: ids, patch: { align } }), 'header alignment'));
  if (c.type == null || c.type === 'number') {
    for (const s of NUMBER_STYLES.slice(1))
      items.push(item(`style-${s.value}`, `Format ${c.name} as ${s.label.toLowerCase()}`, apply({ op: 'format.update', columns: ids, patch: { numberStyle: s.value } }), `number style ${s.example}`));
    items.push(
      item(
        'thousands',
        `${format?.thousands ? 'Hide' : 'Show'} thousands separators in ${c.name}`,
        apply({ op: 'format.update', columns: ids, patch: { thousands: format?.thousands ? null : true } }),
        'number comma grouping',
      ),
    );
    items.push(
      item(
        'signs',
        `${format?.signColors ? 'Stop coloring' : 'Color'} ${c.name} by sign`,
        apply({ op: 'format.update', columns: ids, patch: { signColors: format?.signColors ? null : true } }),
        'number red green negative positive',
      ),
    );
  }
  if (controller.layout.columns[c.id]) items.push(item('reset', `Reset ${c.name} to default`, apply({ op: 'column.reset', columns: ids }), 'clear settings format'));
  return items;
}

/** All but the grid options, which are searched with their own index. */
function buildItems({ controller, columns, colId, actions, onOpen, panels }: CommandPaletteProps): Item[] {
  const items: Item[] = actions.map((a) => ({ id: `grid:${a.id}`, group: 'Do it now', label: a.label, keywords: a.keywords ?? '', shortcut: a.shortcut, run: a.run }));
  if (controller.canUndo)
    items.unshift({ id: 'undo', group: 'Do it now', label: `Undo ${controller.undoLabel ?? ''}`.trim(), keywords: 'undo history', shortcut: MAC ? '⌘Z' : 'Ctrl+Z', run: () => controller.undo() });
  if (controller.canRedo)
    items.push({ id: 'redo', group: 'Do it now', label: `Redo ${controller.redoLabel ?? ''}`.trim(), keywords: 'redo history', shortcut: MAC ? '⇧⌘Z' : 'Ctrl+Y', run: () => controller.redo() });
  for (const c of columns) items.push(...columnItems(controller, c));

  const open = (id: string, label: string, keywords: string, request?: StudioRequest, col?: string, shortcut?: string): Item => ({
    id: `open:${id}`,
    group: 'Open',
    label,
    keywords,
    col,
    shortcut,
    run: () => onOpen(col, request),
  });
  for (const c of columns.map((own) => shownAs(controller, own)))
    items.push(open(c.id, `Customize ${c.name}`, `column inspector settings format header cells ${c.id}`, undefined, c.id, c.id === colId ? (MAC ? '⌘I' : 'Ctrl+I') : undefined));
  items.push(open('list', 'All columns and groups', 'column list group show hide pin', { list: true }));
  if (panels.rules) {
    items.push(open('rules', 'Rules', 'conditional formatting highlight leave out delete rows', { section: 'rules' }));
    items.push(open('filters', 'Saved filters', 'pills views filter', { section: 'filters' }));
    items.push(open('calc', 'Add calculated column', 'formula expression new', { section: 'calculated', after: colId }));
  }
  if (panels.alerts) items.push(open('alerts', 'Alerts', 'notify toast log', { section: 'alerts' }));
  if (panels.options) items.push(open('options', 'Grid options', `settings ${OPTION_CATALOGUE.length} options`, { section: 'options' }));
  return items;
}

/** Every word somewhere in the item; whole label words and the focused column's items first. */
function score(item: Item, words: string[], colId?: string): number {
  const label = item.label.toLowerCase();
  const all = `${label} ${item.keywords.toLowerCase()}`;
  let total = 0;
  for (const w of words) {
    if (!all.includes(w)) return 0;
    total += new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label) ? 3 : label.includes(w) ? 2 : 1;
  }
  return total + (item.col && item.col === colId ? 1 : 0);
}

/**
 * ⌘K: every inspector control for every column, every grid option and the grid's own actions, by
 * name. Results come in three groups: what it does now, what it opens, and the grid options.
 */
export function CommandPalette(props: CommandPaletteProps) {
  const { controller, colId, onClose } = props;
  const version = useSyncExternalStore(controller.subscribe, () => controller.version);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => buildItems(props), [version, props.columns, props.actions, colId]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const pick = (group: Group): Item[] => {
      const pool = items.filter((i) => i.group === group);
      if (!words.length) return pool.filter((i) => !i.col || i.col === colId).slice(0, LIMIT[group]);
      return pool
        .map((i) => [i, score(i, words, colId)] as const)
        .filter(([, s]) => s > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, LIMIT[group])
        .map(([i]) => i);
    };
    const options: Item[] = words.length
      ? searchOptions(query)
          .slice(0, LIMIT['Grid option'])
          .map((o) => ({ id: `option:${o.name}`, group: 'Grid option', label: o.name, hint: o.description, keywords: '', run: () => props.onOpen(colId, { section: 'options', item: o.name }) }))
      : [];
    const ask: Item[] =
      words.length && props.onAsk
        ? [{ id: 'ask', group: 'Ask', label: `Ask the assistant: “${query.trim()}”`, keywords: '', shortcut: MAC ? '⌘J' : 'Ctrl+J', run: () => props.onAsk!(query.trim()) }]
        : [];
    return [...pick('Do it now'), ...pick('Open'), ...(props.panels.options ? options : []), ...ask];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query, colId]);

  useEffect(() => {
    setActive(0);
  }, [query]);
  // In braces: scrollIntoView returns a promise in newer browsers, and an effect returns only a clean-up.
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  // The item runs once the palette has closed and given focus back to the grid, so a panel it opens
  // takes focus from the grid and gives it back there when it closes.
  const pending = useRef<Item | null>(null);
  const runPending = () => {
    const item = pending.current;
    pending.current = null;
    item?.run();
  };
  const run = (item: Item | undefined) => {
    if (!item) return;
    pending.current = item;
    onClose();
    // In case the palette is taken away without handing focus back.
    setTimeout(runPending, 100);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      e.preventDefault();
      setActive((i) => (shown.length ? (i + step + shown.length) % shown.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(shown[active]);
    }
  };

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Overlay className="absolute inset-0 z-30 bg-background/60" />
      <DialogPrimitive.Content
        aria-label="Command palette"
        className="absolute left-1/2 top-12 z-40 flex max-h-[min(460px,calc(100%-64px))] w-[min(560px,calc(100%-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-[var(--radius)] border border-border bg-popover text-popover-foreground shadow-2xl outline-none"
        onKeyDown={onKeyDown}
        onCloseAutoFocus={() => queueMicrotask(runPending)}
      >
        <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">Type to find an action, a column setting or a grid option. Enter runs it.</DialogPrimitive.Description>
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            role="combobox"
            aria-label="Search actions"
            aria-expanded
            aria-controls="wt-palette-list"
            aria-activedescendant={shown[active] ? `wt-palette-${active}` : undefined}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            placeholder="Bold price, row height, export…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <kbd className="rounded-[var(--radius)] border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">Esc</kbd>
        </div>
        <div ref={list} id="wt-palette-list" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-1">
          {shown.map((item, i) => (
            <div key={item.id} role="presentation">
              {item.group !== shown[i - 1]?.group && (
                <div role="presentation" className="px-2 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
                  {item.group}
                </div>
              )}
              <div
                id={`wt-palette-${i}`}
                data-index={i}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={() => run(item)}
                className={cn('flex cursor-default items-center gap-3 rounded-[var(--radius)] px-2 py-1.5 text-xs', i === active && 'bg-accent text-accent-foreground')}
              >
                <span className={cn('shrink-0', item.group === 'Grid option' && 'font-mono')}>{item.label}</span>
                {item.hint && <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{item.hint}</span>}
                {!item.hint && <span className="flex-1" />}
                {item.shortcut && <kbd className="shrink-0 font-mono text-[10px] text-muted-foreground">{item.shortcut}</kbd>}
              </div>
            </div>
          ))}
          {!shown.length && <p className="m-0 p-6 text-center text-xs text-muted-foreground">Nothing matches “{query}”. Try a column name or another word.</p>}
        </div>
        {!query && props.panels.options && (
          <div className="shrink-0 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">Type to search the columns' settings and {OPTION_CATALOGUE.length} grid options.</div>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Root>
  );
}
