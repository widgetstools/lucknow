import { TEXT_COLORS, type LayoutController, type RowLink, type View } from '@widgetstools/grid-config';
import { ArrowLeft, Link2, Plus, Trash2, X } from 'lucide-react';
import { useMemo } from 'react';

import { ColorField } from './composites/color-field';
import { CommitInput } from './composites/commit-input';
import { ExprField } from './composites/expr-field';
import { FieldRow, Section } from './composites/field-row';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import { cn } from './lib/utils';
import { Matches, nextId, useTick } from './RulesPanel';
import type { LinkableGrid, StudioExpressions } from './types';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip } from './ui/tooltip';

const fmt = new Intl.NumberFormat();
const COLORS = TEXT_COLORS.filter((s) => s.value);
const save = (controller: LayoutController, view: View) => controller.apply({ op: 'view.save', view });
/** The list's item for the row link; no view id can be this. */
export const LINK_ITEM = '@link';

/** Saved filters, as the grid shows them as pills: each with its live count. */
export function FilterList({
  controller,
  expressions,
  selected,
  onSelect,
  linkable,
}: {
  controller: LayoutController;
  expressions: StudioExpressions;
  selected: string | null;
  onSelect: (id: string) => void;
  linkable?: () => LinkableGrid[];
}) {
  const views = controller.layout.views ?? [];
  const tick = useTick(1000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => new Map(views.map((v) => [v.id, expressions.check(v.when).ok ? expressions.count(v.when).matches : undefined])), [views, expressions, tick]);
  const add = () => {
    const id = nextId('view', (x) => views.some((v) => v.id === x));
    save(controller, { id, name: `Filter ${id.slice(5)}`, when: 'TRUE' });
    onSelect(id);
  };

  return (
    <>
      <EditorHeader>
        <h3 className="m-0 flex-1 px-1 text-xs font-medium">Saved filters, as pills</h3>
        <Button variant="outline" size="sm" onClick={add}>
          <Plus /> New filter
        </Button>
      </EditorHeader>
      {views.length ? (
        <ul aria-label="Saved filters" className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-2">
          {views.map((v) => {
            const count = counts.get(v.id);
            return (
              <li
                key={v.id}
                tabIndex={0}
                aria-current={v.id === selected || undefined}
                onKeyDown={(e) => e.key === 'Enter' && onSelect(v.id)}
                onClick={() => onSelect(v.id)}
                className={cn(
                  'grid h-8 cursor-default grid-cols-[12px_minmax(0,1fr)_56px] items-center gap-2 rounded-[var(--radius)] px-1.5 text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50',
                  v.id === selected && 'bg-muted',
                )}
              >
                <span aria-hidden="true" className="size-2 rounded-full bg-muted-foreground" style={v.color ? { background: v.color } : undefined} />
                <span className="truncate">{v.name}</span>
                <span className="text-right font-mono tabular-nums text-muted-foreground">{count === undefined ? <span className="text-destructive">error</span> : fmt.format(count)}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <p className="m-0">A saved filter shows as a pill over the grid with its live count; one click shows only its rows.</p>
          <Button size="sm" onClick={add}>
            <Plus /> New filter
          </Button>
        </div>
      )}
      {linkable && (
        <button
          type="button"
          aria-current={selected === LINK_ITEM || undefined}
          onClick={() => onSelect(LINK_ITEM)}
          className={cn('mx-2 mb-2 flex h-8 items-center gap-2 rounded-[var(--radius)] border border-dashed px-2 text-left text-xs hover:bg-muted/60', selected === LINK_ITEM && 'bg-muted')}
        >
          <Link2 className="size-3.5 text-muted-foreground" />
          <span className="flex-1 truncate">{controller.layout.link ? `Follows ${linkName(linkable, controller.layout.link.grid)}` : 'Follow another grid'}</span>
        </button>
      )}
    </>
  );
}

const linkName = (linkable: () => LinkableGrid[], id: string) => linkable().find((g) => g.id === id)?.name ?? id;

/**
 * The row link: this grid shows only the rows that match the row picked in another grid on the
 * page, column by column (this grid's Order = that grid's Order), saved with the layout.
 */
export function LinkEditor({
  controller,
  expressions,
  linkable,
  onBack,
  onClose,
}: {
  controller: LayoutController;
  expressions: StudioExpressions;
  linkable: () => LinkableGrid[];
  onBack: () => void;
  onClose: () => void;
}) {
  const link = controller.layout.link;
  const grids = linkable();
  const own = expressions.columns();
  const other = grids.find((g) => g.id === link?.grid);
  const set = (next: RowLink | null) => controller.apply({ op: 'link.set', link: next });
  const pick = (id: string) => {
    const g = grids.find((x) => x.id === id)!;
    // Start from the columns both grids have, else their first ones.
    const shared = own.filter((c) => g.columns.some((o) => o.id === c.id)).map((c) => ({ column: c.id, from: c.id }));
    set({ ...link, grid: id, match: shared.length ? shared.slice(0, 1) : [{ column: own[0]!.id, from: g.columns[0]!.id }] });
  };
  const line = (i: number, patch: Partial<RowLink['match'][number]>) => link && set({ ...link, match: link.match.map((m, k) => (k === i ? { ...m, ...patch } : m)) });
  const columnSelect = (label: string, value: string, columns: readonly { id: string; name: string }[], onChange: (id: string) => void) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(columns.some((c) => c.id === value) ? columns : [{ id: value, name: value }, ...columns]).map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <>
      <EditorHeader>
        <Tooltip content="Back to columns">
          <Button variant="ghost" size="icon" aria-label="Back to columns" onClick={onBack}>
            <ArrowLeft />
          </Button>
        </Tooltip>
        <h3 className="m-0 flex-1 px-1 text-sm font-semibold">Follow another grid</h3>
        <Tooltip content="Close (Esc)">
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </Tooltip>
      </EditorHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section title="Follow the row picked in">
          {grids.length || link ? (
            <FieldRow label="Grid">{columnSelect('Grid to follow', link?.grid ?? '', grids, pick)}</FieldRow>
          ) : (
            <p className="m-0 px-3 text-xs text-muted-foreground">No other grid on this page has a grid id.</p>
          )}
        </Section>
        {link && (
          <>
            <Section title="Show rows where">
              <div className="flex flex-col gap-1.5 px-3">
                {link.match.map((m, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_24px] items-center gap-1.5 text-xs">
                    {columnSelect(`This grid's column ${i + 1}`, m.column, own, (column) => line(i, { column }))}
                    <span className="text-muted-foreground">equals {other?.name ?? link.grid}’s</span>
                    {columnSelect(`Their column ${i + 1}`, m.from, other?.columns ?? [], (from) => line(i, { from }))}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove line ${i + 1}`}
                      disabled={link.match.length === 1}
                      onClick={() => set({ ...link, match: link.match.filter((_, k) => k !== i) })}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
                <Button variant="ghost" size="sm" className="self-start" disabled={link.match.length >= 10} onClick={() => set({ ...link, match: [...link.match, link.match[0]!] })}>
                  <Plus /> Add a line
                </Button>
              </div>
            </Section>
            <Section title="Before a row is picked">
              <ToggleGroup
                type="single"
                aria-label="Before a row is picked"
                value={link.empty ?? 'all'}
                onValueChange={(v) => v && set(v === 'none' ? { ...link, empty: 'none' } : { grid: link.grid, match: link.match })}
                className="mx-3 self-start"
              >
                <ToggleGroupItem value="all">Every row</ToggleGroupItem>
                <ToggleGroupItem value="none">No rows</ToggleGroupItem>
              </ToggleGroup>
            </Section>
          </>
        )}
      </div>

      <EditorFooter>
        {link && (
          <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => set(null)}>
            <Trash2 /> Stop following
          </Button>
        )}
        <span className="flex-1" />
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}

/** One saved filter: its name, pill color and condition (built or typed, with a live count). */
export function FilterEditor({
  controller,
  view,
  expressions,
  onBack,
  onClose,
}: {
  controller: LayoutController;
  view: View;
  expressions: StudioExpressions;
  onBack: () => void;
  onClose: () => void;
}) {
  const update = (patch: Partial<View>) => {
    const next: View = { ...view, ...patch };
    if (!next.color) delete next.color;
    save(controller, next);
  };
  useTick(1000);

  return (
    <>
      <EditorHeader>
        <Tooltip content="Back to columns">
          <Button variant="ghost" size="icon" aria-label="Back to columns" onClick={onBack}>
            <ArrowLeft />
          </Button>
        </Tooltip>
        <CommitInput
          aria-label="Filter name"
          value={view.name}
          maxLength={60}
          className="h-7 flex-1 border-transparent bg-transparent text-sm font-semibold"
          onCommit={(v) => v.trim() && update({ name: v.trim() })}
        />
        <Tooltip content="Close (Esc)">
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </Tooltip>
      </EditorHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section title="Shows rows when">
          <ExprField
            label="Condition"
            value={view.when}
            onApply={(when) => update({ when })}
            expressions={expressions}
            placeholder='[Status] IN ("NEW", "PARTIALLY_FILLED")'
            builder
            describe={(src) => <Matches src={src} expressions={expressions} />}
          />
        </Section>
        <Section title="Pill">
          <FieldRow label="Color" changed={!!view.color} onReset={() => update({ color: undefined })}>
            <ColorField label="Pill color" value={view.color} swatches={COLORS} onChange={(color) => update({ color })} />
          </FieldRow>
        </Section>
      </div>

      <EditorFooter>
        <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => controller.apply({ op: 'view.remove', id: view.id })}>
          <Trash2 /> Delete filter
        </Button>
        <span className="flex-1" />
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}
