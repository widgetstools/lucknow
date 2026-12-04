import { FILL_COLORS, MAX_DECIMALS, NUMBER_STYLES, type ColumnFormat, type FormatPatch, type TextFormat, type TextPatch } from '@widgetstools/grid-config';
import { useId } from 'react';

import { AlignField } from './align-field';
import { BorderEditor } from './border-editor';
import { ColorField } from './color-field';
import { CommitInput } from './commit-input';
import { FieldRow, Section } from './field-row';
import { StyleFields } from './style-fields';
import { Stepper } from './stepper';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Switch } from '../ui/switch';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';

const NONE = 'none';

const FILL_LABEL = { cell: 'Cell fill', header: 'Header fill', group: 'Group fill' } as const;

/** Text, fill and alignment, and borders: the same rows for cells, headers and group headers. */
export function TextSections({ value, onPatch, what }: { value: TextFormat | undefined; onPatch: (p: TextPatch) => void; what: keyof typeof FILL_LABEL }) {
  return (
    <>
      <Section title="Text">
        <StyleFields value={value} onPatch={onPatch} />
      </Section>
      <Section title="Fill and alignment">
        <FieldRow label="Fill" changed={!!value?.background} onReset={() => onPatch({ background: null })}>
          <ColorField label={FILL_LABEL[what]} value={value?.background} swatches={FILL_COLORS} onChange={(c) => onPatch({ background: c ?? null })} />
        </FieldRow>
        <AlignField value={value?.align} onChange={(align) => onPatch({ align })} />
      </Section>
      <Section title="Borders">
        <BorderEditor value={value} onPatch={onPatch} />
      </Section>
    </>
  );
}

/** A labelled text field that changes the layout on Enter or when you leave it. */
export function TextRow({ label, value, placeholder, onCommit }: { label: string; value: string | undefined; placeholder: string; onCommit: (v: string) => void }) {
  const id = useId();
  return (
    <FieldRow label={label} htmlFor={id} changed={!!value} onReset={() => onCommit('')}>
      <CommitInput id={id} value={value ?? ''} placeholder={placeholder} maxLength={200} onCommit={onCommit} />
    </FieldRow>
  );
}

/**
 * How numbers are written: style, decimals, separators, scale, negatives and affixes, and sign
 * colors where the format can have them (a column's, not a rule's).
 */
export function NumberSection({
  format,
  onPatch,
  title = 'Numbers',
  signColors = true,
}: {
  format: ColumnFormat | undefined;
  onPatch: (p: FormatPatch) => void;
  title?: string;
  signColors?: boolean;
}) {
  const f = format ?? {};
  // Currency, percent and basis points always group thousands.
  const grouped = !!f.numberStyle && f.numberStyle !== 'number' && f.numberStyle !== 'scientific' && f.numberStyle !== 'tick32';
  return (
    <Section title={title}>
      <FieldRow label="Style" changed={!!f.numberStyle} onReset={() => onPatch({ numberStyle: null })}>
        <Select
          value={f.numberStyle ?? 'number'}
          onValueChange={(v) =>
            onPatch({
              numberStyle: v === 'number' ? null : (v as ColumnFormat['numberStyle']),
            })
          }
        >
          <SelectTrigger aria-label="Number style">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NUMBER_STYLES.map((s) => (
              <SelectItem key={s.label} value={s.value ?? 'number'}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldRow>
      <FieldRow label="Decimals" changed={f.decimals != null} onReset={() => onPatch({ decimals: null })}>
        <Stepper label="Decimals" value={f.decimals} placeholder="Auto" min={0} max={MAX_DECIMALS} onChange={(decimals) => onPatch({ decimals })} />
      </FieldRow>
      <FieldRow label="Separators" changed={!!f.thousands} onReset={() => onPatch({ thousands: null })}>
        <Switch aria-label="Thousands separators" checked={grouped || !!f.thousands} disabled={grouped} onCheckedChange={(c) => onPatch({ thousands: c || null })} />
        <span className="text-xs text-muted-foreground">{grouped ? 'Always, for this style' : '1,234,567'}</span>
      </FieldRow>
      <FieldRow label="Scale" changed={!!f.scale} onReset={() => onPatch({ scale: null })}>
        <ToggleGroup type="single" aria-label="Scale" value={f.scale ?? NONE} onValueChange={(v) => v && onPatch({ scale: v === NONE ? null : (v as 'K' | 'M' | 'B') })}>
          <ToggleGroupItem value={NONE}>None</ToggleGroupItem>
          <ToggleGroupItem value="K">K</ToggleGroupItem>
          <ToggleGroupItem value="M">M</ToggleGroupItem>
          <ToggleGroupItem value="B">B</ToggleGroupItem>
        </ToggleGroup>
      </FieldRow>
      <FieldRow label="Negatives" changed={!!f.negative} onReset={() => onPatch({ negative: null })}>
        <ToggleGroup type="single" aria-label="Negative numbers" value={f.negative ?? 'minus'} onValueChange={(v) => v && onPatch({ negative: v === 'parens' ? 'parens' : null })}>
          <ToggleGroupItem value="minus" className="font-mono">
            -1.00
          </ToggleGroupItem>
          <ToggleGroupItem value="parens" className="font-mono">
            (1.00)
          </ToggleGroupItem>
        </ToggleGroup>
      </FieldRow>
      {signColors && (
        <FieldRow label="Sign colors" changed={!!f.signColors} onReset={() => onPatch({ signColors: null })}>
          <Switch aria-label="Color by sign" checked={!!f.signColors} onCheckedChange={(c) => onPatch({ signColors: c || null })} />
          <span className="font-mono text-xs">
            <span className="text-positive">+12</span> <span className="text-negative">−12</span>
          </span>
        </FieldRow>
      )}
      <TextRow label="Prefix" value={f.prefix} placeholder="None" onCommit={(v) => onPatch({ prefix: v.slice(0, 12) || null })} />
      <TextRow label="Suffix" value={f.suffix} placeholder="None" onCommit={(v) => onPatch({ suffix: v.slice(0, 12) || null })} />
    </Section>
  );
}
