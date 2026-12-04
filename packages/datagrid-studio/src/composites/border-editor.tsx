import type { CellBorder, CellSide, TextFormat, TextPatch } from '@widgetstools/grid-config';

import { TEXT_COLORS } from '@widgetstools/grid-config';
import { cn } from '../lib/utils';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { ColorField } from './color-field';
import { FieldRow } from './field-row';

const SIDES: CellSide[] = ['top', 'right', 'bottom', 'left'];

const sidesOf = (b: CellBorder | undefined): CellSide[] => (!b ? [] : b === 'all' ? SIDES : typeof b === 'string' ? [b] : [...b]);
const toBorder = (sides: CellSide[]): CellBorder | null =>
  sides.length === 0 ? null : sides.length === 4 ? 'all' : sides.length === 1 ? sides[0]! : SIDES.filter((s) => sides.includes(s));

/** Per-side borders: a box whose edges toggle, then width, line style and color. */
export function BorderEditor({ value, onPatch }: { value: TextFormat | undefined; onPatch: (p: TextPatch) => void }) {
  const sides = sidesOf(value?.border);
  const toggle = (s: CellSide) => onPatch({ border: toBorder(sides.includes(s) ? sides.filter((x) => x !== s) : [...sides, s]) });
  const edge = (s: CellSide) =>
    cn(
      'absolute rounded-[1px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
      sides.includes(s) ? 'bg-primary' : 'bg-border hover:bg-muted-foreground',
      s === 'top' && 'inset-x-2 top-0.5 h-1',
      s === 'bottom' && 'inset-x-2 bottom-0.5 h-1',
      s === 'left' && 'inset-y-2 left-0.5 w-1',
      s === 'right' && 'inset-y-2 right-0.5 w-1',
    );
  const off = sides.length === 0;
  return (
    <>
      <FieldRow label="Sides" changed={!off} onReset={() => onPatch({ border: null, borderWidth: null, borderStyle: null, borderColor: null })}>
        <div className="relative size-12 shrink-0 rounded-[var(--radius)] border border-dashed border-input" role="group" aria-label="Border sides">
          {SIDES.map((s) => (
            <button key={s} type="button" aria-label={`${s} border`} aria-pressed={sides.includes(s)} className={edge(s)} onClick={() => toggle(s)} />
          ))}
        </div>
        <div className="flex flex-col gap-1">
          <button type="button" className="text-left text-xs text-muted-foreground hover:text-foreground" onClick={() => onPatch({ border: 'all' })}>
            All sides
          </button>
          <button type="button" className="text-left text-xs text-muted-foreground hover:text-foreground" onClick={() => onPatch({ border: null })}>
            None
          </button>
        </div>
      </FieldRow>
      <FieldRow label="Line" changed={!!(value?.borderWidth || value?.borderStyle)} onReset={() => onPatch({ borderWidth: null, borderStyle: null })}>
        <ToggleGroup type="single" aria-label="Border width" disabled={off} value={String(value?.borderWidth ?? 1)} onValueChange={(v) => v && onPatch({ borderWidth: v === '1' ? null : (Number(v) as 2 | 3) })}>
          {[1, 2, 3].map((w) => (
            <ToggleGroupItem key={w} value={String(w)} aria-label={`${w}px`} className="font-mono">
              {w}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup type="single" aria-label="Border style" disabled={off} value={value?.borderStyle ?? 'solid'} onValueChange={(v) => v && onPatch({ borderStyle: v === 'solid' ? null : (v as 'dashed' | 'dotted') })}>
          {(['solid', 'dashed', 'dotted'] as const).map((s) => (
            <ToggleGroupItem key={s} value={s} aria-label={s} title={s}>
              <span className="w-4 border-t-2 border-current" style={{ borderTopStyle: s }} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </FieldRow>
      <FieldRow label="Color" changed={!!value?.borderColor} onReset={() => onPatch({ borderColor: null })}>
        <ColorField label="Border color" value={value?.borderColor} swatches={TEXT_COLORS} onChange={(c) => onPatch({ borderColor: c ?? null })} />
      </FieldRow>
    </>
  );
}
