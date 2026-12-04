import {
  CELL_PARTS,
  HEADER_ICONS,
  HEADER_PARTS,
  MAX_DECIMALS,
  NUMBER_STYLES,
  TEMPLATES,
  columnLayoutSchema,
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
import {
  ArrowLeft,
  Bell,
  Braces,
  Clock,
  Paintbrush,
  Sigma,
  DollarSign,
  Flag,
  Hash,
  ListTree,
  Lock,
  MoreHorizontal,
  Percent,
  RotateCcw,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { AlertEditor, AlertList } from './AlertsPanel';
import { CalculatedEditor } from './CalculatedEditor';
import { ColumnTree } from './ColumnTree';
import { TextRow, TextSections } from './composites/editor-fields';
import { EditingTab } from './EditingTab';
import { FieldRow, Section } from './composites/field-row';
import { OrderedList } from './composites/ordered-list';
import { CellCues } from './CellCues';
import { Stepper } from './composites/stepper';
import { EditorFooter, EditorHeader, StudioShell } from './composites/studio-shell';
import { GroupEditor } from './GroupEditor';
import { OptionsPanel } from './OptionsPanel';
import { columnChanges, type ColumnChange } from './lib/changes';
import { RuleEditor, RuleList } from './RulesPanel';
import type { ColumnStatePatch, InspectorColumn, StudioAlerts, StudioExpressions, StudioGridOptions, StudioRequest } from './types';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Switch } from './ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Textarea } from './ui/textarea';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip, TooltipProvider } from './ui/tooltip';

export type { InspectorColumn };

export interface ColumnInspectorProps {
  /** The grid's layout; every edit is an operation on it, so it can be undone and saved. */
  controller: LayoutController;
  /** Every column, in the grid's display order, with its grid state. */
  columns: readonly InspectorColumn[];
  colId: string;
  onColumnChange: (colId: string) => void;
  onClose: () => void;
  /** Shows, hides, pins or sizes a column. Without it the column list shows names only. */
  onColumnState?: (colId: string, patch: ColumnStatePatch) => void;
  /** Opens a group's editor or the column list, e.g. from the column menu or the format toolbar. */
  request?: StudioRequest;
  /** Checks and previews expressions; without it there are no rules or calculated columns. */
  expressions?: StudioExpressions;
  /** The grid's alerts: the log, and testing one. Without it there is no Alerts panel. */
  alerts?: StudioAlerts;
  /** The grid's options as they are now. Without it there is no Grid options panel. */
  gridOptions?: StudioGridOptions;
}

/** Rules, alerts, grid options (an option to show), or a calculated column (an id, or null for a new one placed after `after`). */
type Place = { kind: 'rules' | 'alerts' | 'options'; id: string | null } | { kind: 'calculated'; id: string | null; after?: string } | null;
const sectionOf = (r: StudioRequest | undefined, has: { expressions: boolean; alerts: boolean; options: boolean }): Place =>
  r?.section === 'options' && has.options
    ? { kind: 'options', id: r.item ?? null }
    : !has.expressions
      ? null
      : r?.section === 'rules' || (r?.section === 'alerts' && has.alerts)
        ? { kind: r.section, id: r.item ?? null }
        : r?.section === 'calculated'
          ? { kind: 'calculated', id: r.item ?? null, after: r.after }
          : null;

const HEADER_PART_LABELS: Record<HeaderPart, string> = {
  label: 'Label and icon',
  sort: 'Sort indicator',
  filter: 'Filter button',
  menu: 'Menu button',
};
const CELL_PART_LABELS: Record<CellPart, string> = {
  change: 'Change arrow',
  value: 'Value',
  bar: 'Data bar',
  badge: 'Change badge',
  pill: 'Value as a pill',
  heat: 'Heat map',
  spark: 'Sparkline',
};
const ICONS: Record<HeaderIcon, { label: string; Icon: LucideIcon }> = {
  dollar: { label: 'Dollar', Icon: DollarSign },
  percent: { label: 'Percent', Icon: Percent },
  hash: { label: 'Hash', Icon: Hash },
  clock: { label: 'Clock', Icon: Clock },
  flag: { label: 'Flag', Icon: Flag },
  star: { label: 'Star', Icon: Star },
  alert: { label: 'Alert', Icon: TriangleAlert },
  trendUp: { label: 'Trend up', Icon: TrendingUp },
  trendDown: { label: 'Trend down', Icon: TrendingDown },
  lock: { label: 'Lock', Icon: Lock },
};
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const NONE = 'none';

type View = 'cells' | 'header' | 'editing' | 'json';

/**
 * Grid Studio for columns: a sheet over the right edge of the grid. The editor shows one column
 * (Cells and Header have the same sections, led by number format for cells and label and icon for
 * headers) or one group. "All columns" opens the column list beside it, to group, show, pin and size
 * columns. Every control is one layout operation, applied at once, so ⌘Z undoes it and Save in the
 * layout menu keeps it; showing, pinning and sizing are grid state, saved with the layout too.
 */
export function ColumnInspector({ controller, columns, colId, onColumnChange, onClose, onColumnState, request, expressions, alerts, gridOptions }: ColumnInspectorProps) {
  useSyncExternalStore(controller.subscribe, () => controller.version);
  const [listOpen, setListOpen] = useState(!!request?.list);
  const [groupId, setGroupId] = useState<string | null>(request?.group ?? null);
  const has = { expressions: !!expressions, alerts: !!alerts, options: !!gridOptions };
  const [section, setSection] = useState<Place>(() => sectionOf(request, has));
  // A later request while open: show what it asks for.
  useEffect(() => {
    if (!request) return;
    if (request.list) setListOpen(true);
    setGroupId(request.group ?? null);
    setSection(sectionOf(request, has));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  const editingGroup = groupId != null && !!controller.layout.groups?.[groupId];
  const column = columns.find((c) => c.id === colId) ?? {
    id: colId,
    name: colId,
  };

  // ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y) undo and redo while focus is in the sheet, outside text fields.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).matches('input, textarea')) return;
    const mod = MAC ? e.metaKey : e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) controller.redo();
      else controller.undo();
    }
  };
  const selectColumn = (id: string) => {
    setGroupId(null);
    setSection(null);
    onColumnChange(id);
  };
  const toColumns = () => setSection(null);

  if (section?.kind === 'options' && gridOptions) {
    return (
      <TooltipProvider delayDuration={400}>
        <StudioShell label="Grid options" description="Every AG Grid option, by its type. Changes apply as you make them." onClose={onClose} onKeyDown={onKeyDown}>
          <OptionsPanel controller={controller} grid={gridOptions} expressions={expressions} focus={section.id ?? undefined} onClose={onClose} />
        </StudioShell>
      </TooltipProvider>
    );
  }
  if (section && section.kind !== 'options' && expressions) {
    const rules = controller.layout.rules ?? [];
    const rule = section.kind === 'rules' ? (rules.find((r) => r.id === section.id) ?? rules[0]) : undefined;
    const alertList = controller.layout.alerts ?? [];
    const alert = section.kind === 'alerts' ? (alertList.find((a) => a.id === section.id) ?? alertList[0]) : undefined;
    const title = { rules: 'Rules', alerts: 'Alerts', options: 'Grid options', calculated: section.id ? 'Edit calculated column' : 'Add calculated column' }[section.kind];
    return (
      <TooltipProvider delayDuration={400}>
        <StudioShell
          label={title}
          description={`Changes apply to the grid as you make them. Undo with ${MAC ? '⌘Z' : 'Ctrl+Z'}.`}
          onClose={onClose}
          onKeyDown={onKeyDown}
          list={
            section.kind === 'rules' ? (
              <RuleList controller={controller} expressions={expressions} selected={rule?.id ?? null} onSelect={(id) => setSection({ kind: 'rules', id })} />
            ) : (
              section.kind === 'alerts' && alerts && <AlertList controller={controller} alerts={alerts} selected={alert?.id ?? null} onSelect={(id) => setSection({ kind: 'alerts', id })} />
            )
          }
        >
          {section.kind === 'calculated' ? (
            <CalculatedEditor
              key={section.id ?? 'new'}
              controller={controller}
              id={section.id}
              after={section.after}
              columns={columns}
              expressions={expressions}
              onDone={selectColumn}
              onBack={toColumns}
              onClose={onClose}
            />
          ) : section.kind === 'alerts' ? (
            alert && alerts ? (
              <AlertEditor key={alert.id} controller={controller} alert={alert} expressions={expressions} alerts={alerts} onBack={toColumns} onClose={onClose} />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">Add an alert to edit it here.</div>
            )
          ) : rule ? (
            <RuleEditor key={rule.id} controller={controller} rule={rule} columns={columns} expressions={expressions} onBack={toColumns} onClose={onClose} />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">Add a rule to edit it here.</div>
          )}
        </StudioShell>
      </TooltipProvider>
    );
  }
  const listToggle = (
    <Button variant="ghost" size="icon" aria-label="All columns" aria-pressed={listOpen} title="All columns and groups" onClick={() => setListOpen((o) => !o)}>
      <ListTree />
    </Button>
  );

  return (
    <TooltipProvider delayDuration={400}>
      <StudioShell
        label={editingGroup ? `Customize group ${controller.layout.groups![groupId!]!.label}` : `Customize ${column.name}`}
        description={`Changes apply to the grid as you make them. Undo with ${MAC ? '⌘Z' : 'Ctrl+Z'}.`}
        onClose={onClose}
        onKeyDown={onKeyDown}
        list={
          listOpen && (
            <ColumnTree
              controller={controller}
              columns={columns}
              selected={editingGroup ? { kind: 'group', id: groupId! } : { kind: 'column', id: colId }}
              pick={request?.pick}
              onSelect={(s) => (s.kind === 'group' ? setGroupId(s.id) : selectColumn(s.id))}
              onColumnState={onColumnState}
            />
          )
        }
      >
        {editingGroup ? (
          <GroupEditor controller={controller} groupId={groupId!} columns={columns} onSelectColumn={selectColumn} onClose={onClose} />
        ) : (
          <ColumnEditor controller={controller} columns={columns} column={column} onColumnChange={selectColumn} onClose={onClose} listToggle={listToggle} expressions={expressions} alerts={!!alerts} onSection={setSection} />
        )}
      </StudioShell>
    </TooltipProvider>
  );
}

function ColumnEditor({
  controller,
  columns,
  column,
  onColumnChange,
  onClose,
  listToggle,
  expressions,
  alerts,
  onSection,
}: {
  controller: LayoutController;
  columns: readonly InspectorColumn[];
  column: InspectorColumn;
  onColumnChange: (colId: string) => void;
  onClose: () => void;
  listToggle: React.ReactNode;
  expressions?: StudioExpressions;
  alerts?: boolean;
  onSection: (s: Place) => void;
}) {
  const colId = column.id;
  const [view, setView] = useState<View>('cells');
  const body = useRef<HTMLDivElement>(null);
  const numeric = column.type == null || column.type === 'number';
  const layout: ColumnLayout = controller.layout.columns[colId] ?? {};
  const format = layout.format;
  const ids = [colId];
  const apply = (op: Op) => controller.apply(op);
  const cells = (patch: FormatPatch) => apply({ op: 'format.update', columns: ids, patch });
  const header = (patch: TextPatch) => apply({ op: 'format.updateHeader', columns: ids, patch });
  const settings = (patch: HeaderPatch) => apply({ op: 'header.update', columns: ids, patch });
  const changes = columnChanges(controller.saved.columns[colId], layout);

  // A different column starts at the top.
  useEffect(() => {
    body.current?.scrollTo?.({ top: 0 });
  }, [colId]);

  return (
    <>
      <EditorHeader>
        {listToggle}
        <Select value={colId} onValueChange={onColumnChange}>
          <SelectTrigger aria-label="Column" className="h-7 w-auto min-w-0 max-w-[200px] gap-1.5 bg-transparent px-2 text-sm font-semibold">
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
        <span className="flex-1" />
        <PresetsMenu
          disabled={!numeric}
          onPick={(f) =>
            apply({
              op: 'format.set',
              columns: ids,
              format: { ...f, header: format?.header },
            })
          }
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More column actions" title="More">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {expressions && (
              <>
                {controller.layout.calculated?.[colId] && (
                  <DropdownMenuItem onSelect={() => onSection({ kind: 'calculated', id: colId })}>
                    <Sigma /> Edit formula…
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => onSection({ kind: 'calculated', id: null, after: colId })}>
                  <Sigma /> Add calculated column…
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onSection({ kind: 'rules', id: null })}>
                  <Paintbrush /> Rules…
                </DropdownMenuItem>
                {alerts && (
                  <DropdownMenuItem onSelect={() => onSection({ kind: 'alerts', id: null })}>
                    <Bell /> Alerts…
                  </DropdownMenuItem>
                )}
              </>
            )}
            {expressions && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={() => setView('json')}>
              <Braces /> Edit as JSON
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!controller.layout.columns[colId]} onSelect={() => apply({ op: 'column.reset', columns: ids })}>
              <RotateCcw /> Reset column
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content="Close (Esc)">
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </Tooltip>
      </EditorHeader>

      <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
        {view === 'json' ? (
          <JsonView value={layout} onBack={() => setView('cells')} onApply={(c) => apply({ op: 'column.set', columns: ids, column: c })} />
        ) : (
          <Tabs value={view} onValueChange={(v) => setView(v as View)}>
            <div className="px-4 py-3">
              <TabsList aria-label="Part of the column">
                <TabsTrigger value="cells">Cells</TabsTrigger>
                <TabsTrigger value="header">Header</TabsTrigger>
                {expressions && <TabsTrigger value="editing">Editing</TabsTrigger>}
              </TabsList>
            </div>

            <TabsContent value="cells">
              {numeric && <NumberSection format={format} onPatch={cells} />}
              <TextSections value={format} onPatch={cells} what="cell" />
              <Section
                title="Parts"
                aside={
                  layout.cells?.parts && (
                    <ResetLink
                      label="cell parts"
                      onClick={() =>
                        apply({
                          op: 'cells.setParts',
                          columns: ids,
                          parts: null,
                        })
                      }
                    />
                  )
                }
              >
                <OrderedList
                  label="Cell parts"
                  items={CELL_PARTS.map((id) => ({
                    id,
                    label: CELL_PART_LABELS[id],
                    // A pill can stand in for the value; without one the value stays.
                    locked: id === 'value' && !layout.cells?.parts?.includes('pill'),
                  }))}
                  value={layout.cells?.parts ?? ['value']}
                  onChange={(parts) => {
                    const next = parts.includes('value') || parts.includes('pill') ? parts : ['value' as const, ...parts];
                    apply({
                      op: 'cells.setParts',
                      columns: ids,
                      parts: next.join() === 'value' ? null : next,
                    });
                  }}
                />
              </Section>
              <Section title="Live cues">
                <CellCues controller={controller} ids={ids} cells={layout.cells} columns={columns} colId={colId} />
              </Section>
            </TabsContent>

            <TabsContent value="header">
              <Section title="Label">
                <TextRow label="Text" value={layout.header?.label} placeholder={column.name} onCommit={(v) => settings({ label: v.trim() || null })} />
                <TextRow label="Tooltip" value={layout.header?.tooltip} placeholder="None" onCommit={(v) => settings({ tooltip: v.trim() || null })} />
                <IconRow value={layout.header?.icon} onChange={(icon) => settings({ icon })} />
              </Section>
              <TextSections value={format?.header} onPatch={header} what="header" />
              <Section title="Parts" aside={layout.header?.parts && <ResetLink label="header parts" onClick={() => settings({ parts: null })} />}>
                <OrderedList
                  label="Header parts"
                  items={HEADER_PARTS.map((id) => ({
                    id,
                    label: HEADER_PART_LABELS[id],
                    locked: id === 'label',
                  }))}
                  value={layout.header?.parts ?? HEADER_PARTS}
                  onChange={(parts) =>
                    settings({
                      parts: parts.join() === HEADER_PARTS.join() ? null : parts,
                    })
                  }
                />
              </Section>
            </TabsContent>

            {expressions && (
              <TabsContent value="editing">
                <EditingTab key={colId} controller={controller} column={column} expressions={expressions} />
              </TabsContent>
            )}
          </Tabs>
        )}
      </div>

      <EditorFooter>
        <ChangesButton changes={changes} />
        <span className="flex-1" />
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}

function NumberSection({ format, onPatch }: { format: ColumnFormat | undefined; onPatch: (p: FormatPatch) => void }) {
  const f = format ?? {};
  // Currency, percent and basis points always group thousands.
  const grouped = !!f.numberStyle && f.numberStyle !== 'number' && f.numberStyle !== 'scientific' && f.numberStyle !== 'tick32';
  return (
    <Section title="Numbers">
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
      <FieldRow label="Sign colors" changed={!!f.signColors} onReset={() => onPatch({ signColors: null })}>
        <Switch aria-label="Color by sign" checked={!!f.signColors} onCheckedChange={(c) => onPatch({ signColors: c || null })} />
        <span className="font-mono text-xs">
          <span className="text-positive">+12</span> <span className="text-negative">−12</span>
        </span>
      </FieldRow>
      <TextRow label="Prefix" value={f.prefix} placeholder="None" onCommit={(v) => onPatch({ prefix: v.slice(0, 12) || null })} />
      <TextRow label="Suffix" value={f.suffix} placeholder="None" onCommit={(v) => onPatch({ suffix: v.slice(0, 12) || null })} />
    </Section>
  );
}

type IconSetting = { name: HeaderIcon; position: 'before' | 'after' };

function IconRow({ value, onChange }: { value: IconSetting | undefined; onChange: (v: IconSetting | null) => void }) {
  return (
    <FieldRow label="Icon" changed={!!value} onReset={() => onChange(null)}>
      <Select
        value={value?.name ?? NONE}
        onValueChange={(v) =>
          onChange(
            v === NONE
              ? null
              : {
                  name: v as HeaderIcon,
                  position: value?.position ?? 'before',
                },
          )
        }
      >
        <SelectTrigger aria-label="Icon">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>None</SelectItem>
          {HEADER_ICONS.map((i) => {
            const { label, Icon } = ICONS[i];
            return (
              <SelectItem key={i} value={i}>
                <span className="flex items-center gap-2">
                  <Icon className="size-3.5 text-muted-foreground" aria-hidden /> {label}
                </span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      {value && (
        <ToggleGroup type="single" aria-label="Icon position" className="shrink-0" value={value.position} onValueChange={(v) => v && onChange({ ...value, position: v as 'before' | 'after' })}>
          <ToggleGroupItem value="before">Before</ToggleGroupItem>
          <ToggleGroupItem value="after">After</ToggleGroupItem>
        </ToggleGroup>
      )}
    </FieldRow>
  );
}

function ResetLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={`Reset ${label}`} onClick={onClick} className="text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground">
      Reset
    </button>
  );
}

function PresetsMenu({ disabled, onPick }: { disabled: boolean; onPick: (f: ColumnFormat) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          <Sparkles /> Presets
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Replaces the cell format</DropdownMenuLabel>
        {TEMPLATES.map((t) => (
          <DropdownMenuItem key={t.id} onSelect={() => onPick(t.format)} className="flex-col items-start gap-0">
            <span>{t.label}</span>
            <span className="text-[11px] text-muted-foreground">{t.description}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const AREAS: ColumnChange['area'][] = ['Numbers', 'Cells', 'Header', 'Editing'];

/** How many properties differ from the saved layout, with the list on click. */
function ChangesButton({ changes }: { changes: readonly ColumnChange[] }) {
  if (!changes.length) return <span className="text-xs text-muted-foreground">No unsaved changes</span>;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-2">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden />
          {changes.length} unsaved {changes.length === 1 ? 'change' : 'changes'}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-60">
        <dl className="m-0 flex flex-col gap-2 text-xs">
          {AREAS.filter((a) => changes.some((c) => c.area === a)).map((a) => (
            <div key={a}>
              <dt className="text-muted-foreground">{a}</dt>
              <dd className="m-0">
                {changes
                  .filter((c) => c.area === a)
                  .map((c) => c.property)
                  .join(', ')}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mb-0 mt-3 border-t border-border pt-2 text-[11px] text-muted-foreground">Save the layout to keep them.</p>
      </PopoverContent>
    </Popover>
  );
}

function JsonView({ value, onBack, onApply }: { value: ColumnLayout; onBack: () => void; onApply: (column: ColumnLayout | null) => void }) {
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
    <section className="flex flex-col gap-2 px-4 py-3" aria-label="Column JSON">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label="Back to settings" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <h3 className="m-0 text-xs font-medium">Column JSON</h3>
      </div>
      <Textarea aria-label="Column layout JSON" spellCheck={false} rows={18} className="font-mono text-[11px]" value={draft} aria-invalid={!!error} onChange={(e) => setDraft(e.target.value)} />
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" disabled={draft === text} onClick={() => (setDraft(text), setError(null))}>
          Revert
        </Button>
        <Button disabled={draft === text} onClick={apply}>
          Apply JSON
        </Button>
      </div>
    </section>
  );
}
