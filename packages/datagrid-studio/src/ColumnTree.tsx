import type { LayoutController } from '@widgetstools/grid-config';
import { Layers, Search, Ungroup } from 'lucide-react';
import { useState } from 'react';

import { CommitInput } from './composites/commit-input';
import { cn } from './lib/utils';
import type { ColumnStatePatch, InspectorColumn, StudioSelection } from './types';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

const ROW = 'grid h-8 grid-cols-[16px_minmax(0,1fr)_36px_72px_52px] items-center gap-2 px-3';
const PIN = { none: 'None', left: 'Left', right: 'Right' } as const;

type Row = { kind: 'group'; id: string } | { kind: 'column'; column: InspectorColumn; inGroup: boolean };

/** The first free "group-N" id, and its "Group N" label. */
function nextGroup(controller: LayoutController): { id: string; label: string } {
  let n = Object.keys(controller.layout.groups ?? {}).length + 1;
  while (controller.layout.groups?.[`group-${n}`]) n++;
  return { id: `group-${n}`, label: `Group ${n}` };
}

/**
 * Every column in display order, its groups around it: select columns and group them, show or hide,
 * pin and size them, and pick the column or group to edit. Column names are the layout's labels.
 */
export function ColumnTree({
  controller,
  columns,
  selected,
  onSelect,
  onColumnState,
}: {
  controller: LayoutController;
  columns: readonly InspectorColumn[];
  selected: StudioSelection;
  onSelect: (s: StudioSelection) => void;
  onColumnState?: (colId: string, patch: ColumnStatePatch) => void;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const groups = controller.layout.groups ?? {};
  const label = (c: InspectorColumn) => controller.layout.columns[c.id]?.header?.label ?? c.name;
  const q = query.trim().toLowerCase();
  const matches = (c: InspectorColumn) => !q || label(c).toLowerCase().includes(q);

  const group = () => {
    const { id, label: name } = nextGroup(controller);
    controller.apply({ op: 'group.create', group: id, label: name, columns: picked });
    setPicked([]);
    onSelect({ kind: 'group', id });
  };

  // Rows in display order; a group's header comes before its first member.
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const c of columns) {
    const gid = Object.keys(groups).find((id) => groups[id]!.columns.includes(c.id));
    const groupMatches = gid && groups[gid]!.label.toLowerCase().includes(q);
    if (!matches(c) && !groupMatches) continue;
    if (gid && !seen.has(gid)) {
      seen.add(gid);
      rows.push({ kind: 'group', id: gid });
    }
    rows.push({ kind: 'column', column: c, inGroup: !!gid });
  }

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search columns" placeholder="Search columns" className="pl-7" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button size="sm" disabled={!picked.length} onClick={group}>
          <Layers /> {picked.length ? `Group ${picked.length} selected` : 'Group'}
        </Button>
      </div>
      <div className={cn(ROW, 'h-7 border-b border-border text-[11px] text-muted-foreground')} aria-hidden>
        <span />
        <span>Column</span>
        <span>Show</span>
        <span>Pin</span>
        <span className="text-right">Width</span>
      </div>
      <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0" aria-label="Columns">
        {rows.map((row) =>
          row.kind === 'group' ? (
            <GroupRow
              key={`g:${row.id}`}
              label={groups[row.id]!.label}
              count={groups[row.id]!.columns.length}
              active={selected.kind === 'group' && selected.id === row.id}
              onSelect={() => onSelect({ kind: 'group', id: row.id })}
              onUngroup={() => controller.apply({ op: 'group.remove', group: row.id })}
            />
          ) : (
            <ColumnRow
              key={row.column.id}
              column={row.column}
              label={label(row.column)}
              inGroup={row.inGroup}
              active={selected.kind === 'column' && selected.id === row.column.id}
              picked={picked.includes(row.column.id)}
              onPick={(on) => setPicked((p) => (on ? [...p, row.column.id] : p.filter((id) => id !== row.column.id)))}
              onSelect={() => onSelect({ kind: 'column', id: row.column.id })}
              onState={onColumnState && ((patch) => onColumnState(row.column.id, patch))}
            />
          ),
        )}
        {!rows.length && <li className="px-3 py-6 text-center text-xs text-muted-foreground">No columns match “{query}”</li>}
      </ul>
    </>
  );
}

function GroupRow({ label, count, active, onSelect, onUngroup }: { label: string; count: number; active: boolean; onSelect: () => void; onUngroup: () => void }) {
  return (
    <li className={cn('flex h-8 items-center gap-2 border-t border-border px-3 first:border-t-0', active && 'bg-accent')}>
      <Layers className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <button type="button" className="min-w-0 flex-1 truncate text-left text-xs font-semibold outline-none focus-visible:underline" aria-current={active || undefined} onClick={onSelect}>
        {label}
      </button>
      <span className="text-[11px] text-muted-foreground">{count} columns</span>
      <Button variant="ghost" size="icon-sm" aria-label={`Ungroup ${label}`} title="Ungroup" onClick={onUngroup}>
        <Ungroup />
      </Button>
    </li>
  );
}

function ColumnRow({
  column,
  label,
  inGroup,
  active,
  picked,
  onPick,
  onSelect,
  onState,
}: {
  column: InspectorColumn;
  label: string;
  inGroup: boolean;
  active: boolean;
  picked: boolean;
  onPick: (on: boolean) => void;
  onSelect: () => void;
  onState?: (patch: ColumnStatePatch) => void;
}) {
  return (
    <li className={cn(ROW, active && 'bg-accent')}>
      <Checkbox aria-label={`Select ${label}`} checked={picked} onCheckedChange={(c) => onPick(c === true)} />
      <button
        type="button"
        aria-current={active || undefined}
        onClick={onSelect}
        className={cn('min-w-0 truncate text-left text-xs outline-none focus-visible:underline', inGroup && 'pl-4', column.hidden && 'text-muted-foreground')}
      >
        {label}
      </button>
      {onState ? (
        <>
          <Checkbox aria-label={`Show ${label}`} checked={!column.hidden} onCheckedChange={(c) => onState({ hide: c !== true })} />
          <Select value={column.pinned ?? 'none'} onValueChange={(v) => onState({ pinned: v === 'none' ? null : (v as 'left' | 'right') })}>
            <SelectTrigger aria-label={`Pin ${label}`} className="h-6 px-1.5 text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(PIN).map(([v, name]) => (
                <SelectItem key={v} value={v}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <CommitInput
            aria-label={`Width of ${label}`}
            inputMode="numeric"
            className="h-6 px-1.5 text-right font-mono text-[11px]"
            value={column.width != null ? String(Math.round(column.width)) : ''}
            onCommit={(v) => {
              const width = Number.parseInt(v, 10);
              if (width >= 20 && width <= 2000) onState({ width });
            }}
          />
        </>
      ) : (
        <span className="col-span-3" />
      )}
    </li>
  );
}
