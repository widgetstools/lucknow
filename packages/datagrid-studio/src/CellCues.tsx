import { TEXT_COLORS, type CellSettings, type LayoutController } from '@widgetstools/grid-config';
import { Plus, X } from 'lucide-react';

import { ColorField } from './composites/color-field';
import { CommitInput } from './composites/commit-input';
import { FieldRow } from './composites/field-row';
import type { InspectorColumn } from './types';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

const OFF = 'off';
const MAX = '__max';
const PILL_SWATCHES = TEXT_COLORS.filter((s) => s.value);

/**
 * The live cues on a column's cells: how a changed cell flashes, the pill color for each value,
 * and what the data bar measures against. Pill and bar settings show while those parts are on.
 */
export function CellCues({
  controller,
  ids,
  cells,
  columns,
  colId,
}: {
  controller: LayoutController;
  ids: string[];
  cells: CellSettings | undefined;
  columns: readonly InspectorColumn[];
  colId: string;
}) {
  const update = (patch: Record<string, unknown>) => controller.apply({ op: 'cells.update', columns: ids, patch } as never);
  const parts = cells?.parts ?? ['value'];
  const pills = Object.entries(cells?.pills ?? {});
  const setPills = (entries: [string, string][]) => update({ pills: entries.length ? Object.fromEntries(entries) : null });
  const others = columns.filter((c) => c.id !== colId && (c.type === undefined || c.type === 'number'));

  return (
    <>
      <FieldRow label="Flash" changed={!!cells?.flash} onReset={() => update({ flash: null })}>
        <ToggleGroup type="single" aria-label="Flash" value={cells?.flash ?? OFF} onValueChange={(v) => v && update({ flash: v === OFF ? null : v })}>
          <ToggleGroupItem value={OFF}>Off</ToggleGroupItem>
          <ToggleGroupItem value="change">On change</ToggleGroupItem>
          <ToggleGroupItem value="tick">Up and down</ToggleGroupItem>
        </ToggleGroup>
      </FieldRow>

      {parts.includes('bar') && (
        <FieldRow label="Bar length" changed={!!cells?.barOf} onReset={() => update({ barOf: null })}>
          <Select value={cells?.barOf ?? MAX} onValueChange={(v) => update({ barOf: v === MAX ? null : v })}>
            <SelectTrigger aria-label="Bar length" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={MAX}>Largest in the column</SelectItem>
              {others.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  Against {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldRow>
      )}

      {parts.includes('pill') && (
        <div role="group" aria-label="Pill colors" className="flex flex-col gap-1 pt-1">
          {pills.map(([value, color], i) => (
            <div key={value} className="grid grid-cols-[84px_1fr_20px] items-center gap-2">
              <CommitInput
                aria-label={`Pill value ${i + 1}`}
                value={value}
                maxLength={100}
                className="h-7 font-mono text-xs"
                onCommit={(v) => v.trim() && setPills(pills.map((p, j) => (j === i ? [v.trim(), p[1]] : p)))}
              />
              <ColorField label={`${value} color`} value={color} swatches={PILL_SWATCHES} onChange={(c) => c && setPills(pills.map((p, j) => (j === i ? [p[0], c] : p)))} />
              <button
                type="button"
                aria-label={`Remove ${value}`}
                onClick={() => setPills(pills.filter((_, j) => j !== i))}
                className="grid size-5 place-items-center rounded-[var(--radius)] text-muted-foreground/70 hover:bg-muted hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
          <div className="grid grid-cols-[84px_1fr_20px] items-center gap-2">
            <span className="text-xs text-muted-foreground">{pills.length ? 'Add value' : 'Pill colors'}</span>
            <CommitInput
              key={pills.length}
              aria-label="New pill value"
              placeholder="A value, such as BUY"
              value=""
              maxLength={100}
              className="h-7 font-mono text-xs"
              onCommit={(v) => v.trim() && !cells?.pills?.[v.trim()] && setPills([...pills, [v.trim(), PILL_SWATCHES[pills.length % PILL_SWATCHES.length]!.value!]])}
            />
            <Plus className="size-3 text-muted-foreground/70" aria-hidden />
          </div>
          <p className="m-0 text-xs text-muted-foreground">Values not listed get a neutral pill.</p>
        </div>
      )}
    </>
  );
}
