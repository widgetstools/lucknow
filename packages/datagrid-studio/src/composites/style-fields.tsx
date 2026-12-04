import { FONT_SIZES, TEXT_COLORS, type TextFormat, type TextPatch } from '@widgetstools/grid-config';
import { CaseSensitive, Italic, Underline } from 'lucide-react';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { ColorField } from './color-field';
import { FieldRow } from './field-row';

const DEFAULT = '_';
const weightOf = (f: TextFormat | undefined) => (f?.bold ? 'bold' : f?.weight === 600 ? 'semibold' : 'regular');

/** Text rows shared by headers and cells: font, size, weight, italic and underline, case, color. */
export function StyleFields({ value, onPatch }: { value: TextFormat | undefined; onPatch: (p: TextPatch) => void }) {
  const styles = [value?.italic && 'italic', value?.underline && 'underline'].filter(Boolean) as string[];
  return (
    <>
      <FieldRow label="Font" changed={!!(value?.fontFamily || value?.fontSize)} onReset={() => onPatch({ fontFamily: null, fontSize: null })}>
        <Select value={value?.fontFamily ?? 'sans'} onValueChange={(v) => onPatch({ fontFamily: v === 'sans' ? null : (v as 'mono') })}>
          <SelectTrigger aria-label="Font family">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="sans">Sans</SelectItem>
            <SelectItem value="mono">Mono</SelectItem>
          </SelectContent>
        </Select>
        <Select value={value?.fontSize ? String(value.fontSize) : DEFAULT} onValueChange={(v) => onPatch({ fontSize: v === DEFAULT ? null : Number(v) })}>
          <SelectTrigger aria-label="Font size" className="w-20 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT}>Auto</SelectItem>
            {FONT_SIZES.map((s) => (
              <SelectItem key={s} value={String(s)}>
                {s}px
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldRow>
      <FieldRow label="Weight" changed={weightOf(value) !== 'regular'} onReset={() => onPatch({ bold: null, weight: null })}>
        <ToggleGroup
          type="single"
          aria-label="Weight"
          value={weightOf(value)}
          onValueChange={(v) => v && onPatch(v === 'bold' ? { bold: true, weight: null } : { bold: null, weight: v === 'semibold' ? 600 : null })}
        >
          <ToggleGroupItem value="regular">Regular</ToggleGroupItem>
          <ToggleGroupItem value="semibold" className="font-semibold">
            Semibold
          </ToggleGroupItem>
          <ToggleGroupItem value="bold" className="font-bold">
            Bold
          </ToggleGroupItem>
        </ToggleGroup>
      </FieldRow>
      <FieldRow label="Style" changed={styles.length > 0 || !!value?.textCase} onReset={() => onPatch({ italic: null, underline: null, textCase: null })}>
        <ToggleGroup type="multiple" aria-label="Text style" value={styles} onValueChange={(v) => onPatch({ italic: v.includes('italic') || null, underline: v.includes('underline') || null })}>
          <ToggleGroupItem value="italic" aria-label="Italic">
            <Italic />
          </ToggleGroupItem>
          <ToggleGroupItem value="underline" aria-label="Underline">
            <Underline />
          </ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup type="single" aria-label="Letter case" value={value?.textCase ?? 'none'} onValueChange={(v) => v && onPatch({ textCase: v === 'none' ? null : (v as TextFormat['textCase']) })}>
          <ToggleGroupItem value="none" aria-label="As written">
            <CaseSensitive />
          </ToggleGroupItem>
          <ToggleGroupItem value="upper" aria-label="Uppercase">
            AB
          </ToggleGroupItem>
          <ToggleGroupItem value="lower" aria-label="Lowercase">
            ab
          </ToggleGroupItem>
          <ToggleGroupItem value="capitalize" aria-label="Capitalized">
            Ab
          </ToggleGroupItem>
        </ToggleGroup>
      </FieldRow>
      <FieldRow label="Color" changed={!!value?.color} onReset={() => onPatch({ color: null })}>
        <ColorField label="Text color" value={value?.color} swatches={TEXT_COLORS} onChange={(c) => onPatch({ color: c ?? null })} />
      </FieldRow>
    </>
  );
}
