import { codeIssue, CURRENCIES, DATE_FORMATS, FILL_COLORS, MAX_DECIMALS, NUMBER_STYLES, type ColumnFormat, type FormatPatch, type TextFormat, type TextPatch } from '@widgetstools/grid-config';
import { useId, useState } from 'react';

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
  numeric = true,
}: {
  format: ColumnFormat | undefined;
  onPatch: (p: FormatPatch) => void;
  title?: string;
  signColors?: boolean;
  /** Without numbers (a text or date column), only dates, times and format codes. */
  numeric?: boolean;
}) {
  const f = format ?? {};
  // Currency, percent and basis points always group thousands.
  const grouped = f.numberStyle === 'currency' || f.numberStyle === 'accounting' || f.numberStyle === 'percent' || f.numberStyle === 'bps';
  const money = f.numberStyle === 'currency' || f.numberStyle === 'accounting';
  return (
    <Section title={title}>
      {numeric && (
        <>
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
          {money && (
            <FieldRow label="Currency" changed={!!f.currency} onReset={() => onPatch({ currency: null })}>
              <Select value={f.currency ?? 'USD'} onValueChange={(v) => onPatch({ currency: v === 'USD' ? null : v })}>
                <SelectTrigger aria-label="Currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([...CURRENCIES, f.currency ?? 'USD'])].map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FieldRow>
          )}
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
        </>
      )}
      <FieldRow label="Date or time" changed={!!f.code && DATE_FORMATS.some((d) => d.code === f.code)} onReset={() => onPatch({ code: null })}>
        <Select value={DATE_FORMATS.find((d) => d.code === f.code)?.code ?? NONE} onValueChange={(v) => onPatch({ code: v === NONE ? null : v })}>
          <SelectTrigger aria-label="Date or time format">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>None</SelectItem>
            {DATE_FORMATS.map((d) => (
              <SelectItem key={d.code} value={d.code}>
                {d.group}: {d.label} <span className="ml-auto pl-3 font-mono text-muted-foreground">{d.code}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldRow>
      <CodeRow value={f.code} onCommit={(code) => onPatch({ code })} />
    </Section>
  );
}

/** An Excel format code, checked as you type it: it is used over the other number settings. */
function CodeRow({ value, onCommit }: { value: string | undefined; onCommit: (code: string | null) => void }) {
  const id = useId();
  const [issue, setIssue] = useState<string | undefined>();
  return (
    <>
      <FieldRow label="Format code" htmlFor={id} changed={!!value} onReset={() => (setIssue(undefined), onCommit(null))}>
        <CommitInput
          id={id}
          value={value ?? ''}
          placeholder="#,##0.00;[Red](#,##0.00)"
          maxLength={100}
          className="font-mono"
          aria-invalid={!!issue}
          aria-describedby={issue ? `${id}-issue` : undefined}
          onCommit={(v) => {
            const code = v.trim();
            const problem = code ? codeIssue(code) : undefined;
            setIssue(problem);
            if (!problem) onCommit(code || null);
          }}
        />
      </FieldRow>
      {issue ? (
        <p id={`${id}-issue`} role="alert" className="m-0 pb-1 text-xs text-destructive">
          {issue}
        </p>
      ) : (
        value && <p className="m-0 pb-1 text-xs text-muted-foreground">The code decides how values are written, over the settings above.</p>
      )}
    </>
  );
}
