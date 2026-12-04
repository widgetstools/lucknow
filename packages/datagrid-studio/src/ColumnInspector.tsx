import {
  CELL_PARTS,
  FILL_COLORS,
  HEADER_ICONS,
  HEADER_PARTS,
  MAX_DECIMALS,
  NUMBER_STYLES,
  TEMPLATES,
  columnLayoutSchema,
  diffLayouts,
  emptyLayout,
  formatNumber,
  type CellPart,
  type ColumnFormat,
  type ColumnLayout,
  type FormatPatch,
  type HeaderIcon,
  type HeaderPart,
  type HeaderPatch,
  type LayoutController,
  type Op,
  type TextPatch,
} from '@widgetstools/grid-config';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { AlignField } from './composites/align-field';
import { BorderEditor } from './composites/border-editor';
import { ChangeList } from './composites/change-list';
import { ColorField } from './composites/color-field';
import { CommitInput } from './composites/commit-input';
import { FieldRow } from './composites/field-row';
import { OrderedList } from './composites/ordered-list';
import { Stepper } from './composites/stepper';
import { StyleFields } from './composites/style-fields';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from './ui/accordion';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Switch } from './ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Textarea } from './ui/textarea';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { TooltipProvider } from './ui/tooltip';

export interface InspectorColumn {
  id: string;
  /** The column's own name, before any label from the layout. */
  name: string;
  type?: 'text' | 'number' | 'date' | 'boolean';
}

export interface ColumnInspectorProps {
  /** The grid's layout; every edit is an operation on it, so it can be undone and saved. */
  controller: LayoutController;
  columns: readonly InspectorColumn[];
  colId: string;
  onColumnChange: (colId: string) => void;
  onClose: () => void;
}

const HEADER_PART_LABELS: Record<HeaderPart, string> = { label: 'Label and icon', sort: 'Sort indicator', filter: 'Filter button', menu: 'Menu button' };
const CELL_PART_LABELS: Record<CellPart, string> = { change: 'Change arrow', value: 'Value', bar: 'Data bar', badge: 'Change badge' };
const ICON_LABELS: Record<HeaderIcon, string> = {
  dollar: 'Dollar',
  percent: 'Percent',
  hash: 'Hash',
  clock: 'Clock',
  flag: 'Flag',
  star: 'Star',
  alert: 'Alert',
  trendUp: 'Trend up',
  trendDown: 'Trend down',
  lock: 'Lock',
};
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const SAMPLE = -1234567.891;

/**
 * The column inspector: header, cells and number format for one column, docked beside the grid.
 * Every control makes one layout operation, so ⌘Z undoes it and the layout menu can save it.
 */
export function ColumnInspector({ controller, columns, colId, onColumnChange, onClose }: ColumnInspectorProps) {
  useSyncExternalStore(controller.subscribe, () => controller.version);
  // Keyboard users land in the inspector when it opens.
  const root = useRef<HTMLElement>(null);
  useEffect(() => root.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus(), []);
  const column = columns.find((c) => c.id === colId) ?? { id: colId, name: colId };
  const layout: ColumnLayout = controller.layout.columns[colId] ?? {};
  const format = layout.format;
  const ids = [colId];
  const apply = (op: Op) => controller.apply(op);
  const cells = (patch: FormatPatch) => apply({ op: 'format.update', columns: ids, patch });
  const header = (patch: TextPatch) => apply({ op: 'format.updateHeader', columns: ids, patch });
  const settings = (patch: HeaderPatch) => apply({ op: 'header.update', columns: ids, patch });

  const nameOf = (id: string) => columns.find((c) => c.id === id)?.name ?? id;
  const only = (l: typeof controller.layout) => ({ ...emptyLayout(), columns: l.columns[colId] ? { [colId]: l.columns[colId]! } : {} });
  const changes = diffLayouts(only(controller.saved), only(controller.layout), { columnName: nameOf });

  // ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y) undo and redo while focus is in the inspector; Escape closes it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = MAC ? e.metaKey : e.ctrlKey;
    const target = e.target as HTMLElement;
    if (target.matches('input, textarea')) return;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) controller.redo();
      else controller.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      controller.redo();
    } else if (e.key === 'Escape' && !e.defaultPrevented) {
      onClose();
    }
  };

  return (
    <TooltipProvider delayDuration={400}>
      <aside
        ref={root}
        aria-label={`Customize ${column.name}`}
        onKeyDown={onKeyDown}
        className="flex h-full w-[300px] shrink-0 flex-col border-l border-border bg-background text-foreground"
      >
        <header className="flex h-10 shrink-0 items-center gap-1.5 border-b border-border pl-3 pr-1.5">
          <Select value={colId} onValueChange={onColumnChange}>
            <SelectTrigger aria-label="Column" className="h-7 border-transparent px-1.5 text-sm font-medium hover:bg-accent">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {columns.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="icon" aria-label="Close inspector" onClick={onClose}>
            <X />
          </Button>
        </header>

        <Tabs defaultValue="header" className="flex-1">
          <TabsList>
            <TabsTrigger value="header">Header</TabsTrigger>
            <TabsTrigger value="cells">Cells</TabsTrigger>
            <TabsTrigger value="format">Format</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
          </TabsList>

          <TabsContent value="header">
            <Sections ids={['label', 'icon', 'parts']}>
              <Section id="label" title="Label">
                <TextRow label="Text" value={layout.header?.label} placeholder={column.name} onCommit={(v) => settings({ label: v.trim() || null })} />
                <TextRow label="Tooltip" value={layout.header?.tooltip} placeholder="None" onCommit={(v) => settings({ tooltip: v.trim() || null })} />
                <StyleFields value={format?.header} onPatch={header} />
                <FieldRow label="Fill" changed={!!format?.header?.background} onReset={() => header({ background: null })}>
                  <ColorField label="Header fill" value={format?.header?.background} swatches={FILL_COLORS} onChange={(c) => header({ background: c ?? null })} />
                </FieldRow>
                <AlignField value={format?.header?.align} onChange={(align) => header({ align })} />
              </Section>
              <Section id="icon" title="Icon">
                <FieldRow label="Position" changed={!!layout.header?.icon} onReset={() => settings({ icon: null })}>
                  <ToggleGroup
                    type="single"
                    aria-label="Icon position"
                    value={layout.header?.icon?.position ?? 'none'}
                    onValueChange={(v) => v && settings({ icon: v === 'none' ? null : { name: layout.header?.icon?.name ?? 'dollar', position: v as 'before' | 'after' } })}
                  >
                    <ToggleGroupItem value="none">None</ToggleGroupItem>
                    <ToggleGroupItem value="before">Before</ToggleGroupItem>
                    <ToggleGroupItem value="after">After</ToggleGroupItem>
                  </ToggleGroup>
                </FieldRow>
                <FieldRow label="Icon">
                  <Select
                    disabled={!layout.header?.icon}
                    value={layout.header?.icon?.name ?? 'dollar'}
                    onValueChange={(v) => layout.header?.icon && settings({ icon: { ...layout.header.icon, name: v as HeaderIcon } })}
                  >
                    <SelectTrigger aria-label="Icon">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {HEADER_ICONS.map((i) => (
                        <SelectItem key={i} value={i}>
                          {ICON_LABELS[i]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FieldRow>
              </Section>
              <Section id="parts" title="Header parts" changed={!!layout.header?.parts} onReset={() => settings({ parts: null })}>
                <OrderedList
                  label="Header parts"
                  items={HEADER_PARTS.map((id) => ({ id, label: HEADER_PART_LABELS[id], locked: id === 'label' }))}
                  value={layout.header?.parts ?? HEADER_PARTS}
                  onChange={(parts) => settings({ parts: parts.join() === HEADER_PARTS.join() ? null : parts })}
                />
              </Section>
            </Sections>
          </TabsContent>

          <TabsContent value="cells">
            <Sections ids={['text', 'fill', 'borders', 'parts']}>
              <Section id="text" title="Text">
                <StyleFields value={format} onPatch={cells} />
              </Section>
              <Section id="fill" title="Fill and alignment">
                <FieldRow label="Fill" changed={!!format?.background} onReset={() => cells({ background: null })}>
                  <ColorField label="Cell fill" value={format?.background} swatches={FILL_COLORS} onChange={(c) => cells({ background: c ?? null })} />
                </FieldRow>
                <AlignField value={format?.align} onChange={(align) => cells({ align })} />
              </Section>
              <Section id="borders" title="Borders">
                <BorderEditor value={format} onPatch={cells} />
              </Section>
              <Section id="parts" title="Cell parts" changed={!!layout.cells?.parts} onReset={() => apply({ op: 'cells.setParts', columns: ids, parts: null })}>
                <OrderedList
                  label="Cell parts"
                  items={CELL_PARTS.map((id) => ({ id, label: CELL_PART_LABELS[id], locked: id === 'value' }))}
                  value={layout.cells?.parts ?? ['value']}
                  onChange={(parts) => apply({ op: 'cells.setParts', columns: ids, parts })}
                />
              </Section>
            </Sections>
          </TabsContent>

          <TabsContent value="format">
            <NumberFormat format={format} isNumber={column.type == null || column.type === 'number'} onPatch={cells} onSet={(f) => apply({ op: 'format.set', columns: ids, format: f })} />
          </TabsContent>

          <TabsContent value="json" className="p-3">
            <JsonEditor value={layout} onApply={(column) => apply({ op: 'column.set', columns: ids, column })} />
          </TabsContent>
        </Tabs>

        <footer className="flex h-11 shrink-0 items-center gap-1.5 border-t border-border px-3">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" disabled={!changes.length}>
                {changes.length > 0 && <span className="size-1.5 rounded-full bg-primary" aria-hidden />}
                {changes.length ? `${changes.length} unsaved change${changes.length === 1 ? '' : 's'}` : 'Saved'}
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" className="w-64">
              <ChangeList changes={changes} />
            </PopoverContent>
          </Popover>
          <span className="flex-1" />
          <Button variant="outline" disabled={!controller.layout.columns[colId]} onClick={() => apply({ op: 'column.reset', columns: ids })}>
            Reset column
          </Button>
          <Button onClick={onClose}>Done</Button>
        </footer>
      </aside>
    </TooltipProvider>
  );
}

function Sections({ ids, children }: { ids: string[]; children: ReactNode }) {
  return (
    <Accordion type="multiple" defaultValue={ids}>
      {children}
    </Accordion>
  );
}

function Section({ id, title, changed, onReset, children }: { id: string; title: string; changed?: boolean; onReset?: () => void; children: ReactNode }) {
  return (
    <AccordionItem value={id}>
      <div className="flex items-center pr-3">
        <AccordionTrigger>{title}</AccordionTrigger>
        {changed && onReset && (
          <button type="button" onClick={onReset} className="text-xs text-muted-foreground hover:text-foreground">
            Reset
          </button>
        )}
      </div>
      <AccordionContent>{children}</AccordionContent>
    </AccordionItem>
  );
}

function TextRow({ label, value, placeholder, onCommit }: { label: string; value: string | undefined; placeholder: string; onCommit: (v: string) => void }) {
  const id = useId();
  return (
    <FieldRow label={label} htmlFor={id} changed={!!value} onReset={() => onCommit('')}>
      <CommitInput id={id} value={value ?? ''} placeholder={placeholder} maxLength={200} onCommit={onCommit} />
    </FieldRow>
  );
}

function NumberFormat({ format, isNumber, onPatch, onSet }: { format: ColumnFormat | undefined; isNumber: boolean; onPatch: (p: FormatPatch) => void; onSet: (f: ColumnFormat) => void }) {
  const f = format ?? {};
  const grouped = !!f.numberStyle && f.numberStyle !== 'number' && f.numberStyle !== 'scientific' && f.numberStyle !== 'tick32';
  return (
    <Sections ids={['number', 'affixes', 'templates']}>
      {!isNumber && <p className="px-3 pt-3 text-xs text-muted-foreground">This column holds no numbers, so number formats won’t show.</p>}
      <Section id="number" title="Number">
        <div className="mb-1 flex h-9 items-center justify-end rounded-[var(--radius)] bg-muted px-2 font-mono text-sm" aria-label="Preview">
          <span className={f.signColors ? 'text-negative' : undefined}>{formatNumber(SAMPLE, f)}</span>
        </div>
        <FieldRow label="Style" changed={!!f.numberStyle} onReset={() => onPatch({ numberStyle: null })}>
          <Select value={f.numberStyle ?? 'number'} onValueChange={(v) => onPatch({ numberStyle: v === 'number' ? null : (v as ColumnFormat['numberStyle']) })}>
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
          {/* Currency, percent and basis points always group thousands. */}
          <Switch
            aria-label="Thousands separators"
            checked={grouped || !!f.thousands}
            disabled={grouped}
            onCheckedChange={(c) => onPatch({ thousands: c || null })}
          />
        </FieldRow>
        <FieldRow label="Scale" changed={!!f.scale} onReset={() => onPatch({ scale: null })}>
          <ToggleGroup type="single" aria-label="Scale" value={f.scale ?? 'none'} onValueChange={(v) => v && onPatch({ scale: v === 'none' ? null : (v as 'K' | 'M' | 'B') })}>
            <ToggleGroupItem value="none">None</ToggleGroupItem>
            <ToggleGroupItem value="K">K</ToggleGroupItem>
            <ToggleGroupItem value="M">M</ToggleGroupItem>
            <ToggleGroupItem value="B">B</ToggleGroupItem>
          </ToggleGroup>
        </FieldRow>
        <FieldRow label="Negative" changed={!!(f.negative || f.signColors)} onReset={() => onPatch({ negative: null, signColors: null })}>
          <ToggleGroup type="single" aria-label="Negative numbers" value={f.negative ?? 'minus'} onValueChange={(v) => v && onPatch({ negative: v === 'parens' ? 'parens' : null })}>
            <ToggleGroupItem value="minus" className="font-mono">
              -1.00
            </ToggleGroupItem>
            <ToggleGroupItem value="parens" className="font-mono">
              (1.00)
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="multiple" aria-label="Sign colors" value={f.signColors ? ['on'] : []} onValueChange={(v) => onPatch({ signColors: v.includes('on') || null })}>
            <ToggleGroupItem value="on" className="text-negative data-[state=on]:text-negative">
              Red
            </ToggleGroupItem>
          </ToggleGroup>
        </FieldRow>
      </Section>
      <Section id="affixes" title="Prefix and suffix">
        <TextRow label="Prefix" value={f.prefix} placeholder="None" onCommit={(v) => onPatch({ prefix: v.slice(0, 12) || null })} />
        <TextRow label="Suffix" value={f.suffix} placeholder="None" onCommit={(v) => onPatch({ suffix: v.slice(0, 12) || null })} />
      </Section>
      <Section id="templates" title="Templates">
        <div className="grid grid-cols-2 gap-1">
          {TEMPLATES.map((t) => (
            <Button
              key={t.id}
              variant="outline"
              title={t.description}
              className="h-auto min-w-0 flex-col items-start gap-0 whitespace-normal py-1.5 text-left"
              onClick={() => onSet({ ...t.format, header: format?.header })}
            >
              <span>{t.label}</span>
              <span className="w-full truncate text-[11px] font-normal text-muted-foreground">{t.description}</span>
            </Button>
          ))}
        </div>
      </Section>
    </Sections>
  );
}

function JsonEditor({ value, onApply }: { value: ColumnLayout; onApply: (column: ColumnLayout | null) => void }) {
  const text = JSON.stringify(value, null, 2);
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => (setDraft(text), setError(null)), [text]);
  const apply = () => {
    try {
      const parsed = columnLayoutSchema.parse(JSON.parse(draft));
      onApply(Object.keys(parsed).length ? parsed : null);
      setError(null);
    } catch (e) {
      setError(e instanceof SyntaxError ? `Not valid JSON: ${e.message}` : 'That isn’t a column layout. Check the key names and values.');
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <Textarea aria-label="Column layout JSON" spellCheck={false} rows={16} className="font-mono text-[11px]" value={draft} aria-invalid={!!error} onChange={(e) => setDraft(e.target.value)} />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <Button variant="outline" disabled={draft === text} onClick={() => (setDraft(text), setError(null))}>
          Revert
        </Button>
        <Button disabled={draft === text} onClick={apply}>
          Apply JSON
        </Button>
      </div>
    </div>
  );
}
