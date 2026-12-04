import { GROUP_SHOWS, groupOf, groupShowsValid, type LayoutController, type TextPatch } from '@widgetstools/grid-config';
import { Layers, Plus, Ungroup, X } from 'lucide-react';
import { useId, useState } from 'react';

import { CommitInput } from './composites/commit-input';
import { TextSections } from './composites/editor-fields';
import { FieldRow, Section } from './composites/field-row';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import type { InspectorColumn } from './types';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Switch } from './ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

type Show = (typeof GROUP_SHOWS)[number];
const ROW = 'grid h-8 grid-cols-[minmax(0,1fr)_156px_24px] items-center gap-2';
const SHOW_LABELS: Record<Show, string> = { always: 'Always', open: 'Open', closed: 'Closed' };
const SHOW_TITLES: Record<Show, string> = {
  always: 'Shows whether the group is open or closed',
  open: 'Shows only while the group is open',
  closed: 'Shows only while the group is closed, e.g. a total',
};

/**
 * One column group, in the column editor's shape: Columns (label, members and when each shows,
 * keep together) and Header (the group header's text, fill, alignment and borders).
 */
export function GroupEditor({
  controller,
  groupId,
  columns,
  onSelectColumn,
  onClose,
}: {
  controller: LayoutController;
  groupId: string;
  columns: readonly InspectorColumn[];
  onSelectColumn: (colId: string) => void;
  onClose: () => void;
}) {
  const labelId = useId();
  const [tab, setTab] = useState<'columns' | 'header'>('columns');
  const layout = controller.layout;
  const g = layout.groups?.[groupId];
  if (!g) return null;
  const group = groupId;
  const name = (id: string) => layout.columns[id]?.header?.label ?? columns.find((c) => c.id === id)?.name ?? id;
  // Members in the grid's order, then any the grid doesn't show yet.
  const members = [...columns.filter((c) => g.columns.includes(c.id)).map((c) => c.id), ...g.columns.filter((id) => !columns.some((c) => c.id === id))];
  const others = columns.filter((c) => !g.columns.includes(c.id));
  const showOf = (id: string): Show => g.show?.[id] ?? 'always';
  // An option is off when it would leave the group open or closed with no column showing.
  const allowed = (id: string, s: Show) => {
    const { [id]: _old, ...rest } = g.show ?? {};
    return groupShowsValid({ columns: g.columns, show: s === 'always' ? rest : { ...rest, [id]: s } });
  };
  const collapsible = !!g.show && Object.keys(g.show).length > 0;
  const shownWhen = (state: 'open' | 'closed') => members.filter((id) => showOf(id) !== (state === 'open' ? 'closed' : 'open')).map(name);
  const style = (patch: TextPatch) => controller.apply({ op: 'group.style', group, patch });

  return (
    <>
      <EditorHeader>
        <Layers className="ml-1 size-4 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 px-1">
          <div className="truncate text-sm font-semibold">{g.label}</div>
          <div className="text-[11px] text-muted-foreground">
            Group of {members.length} {members.length === 1 ? 'column' : 'columns'}
          </div>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </EditorHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Tabs value={tab} onValueChange={(v) => setTab(v as 'columns' | 'header')}>
          <div className="px-4 py-3">
            <TabsList aria-label="Part of the group">
              <TabsTrigger value="columns">Columns</TabsTrigger>
              <TabsTrigger value="header">Header</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="columns">
            <Section title="Label">
              <FieldRow label="Text" htmlFor={labelId}>
                <CommitInput id={labelId} value={g.label} maxLength={100} onCommit={(v) => v.trim() && controller.apply({ op: 'group.rename', group, label: v.trim() })} />
              </FieldRow>
            </Section>

            <Section title="Columns">
              <p className="mb-2 text-[11px] leading-4 text-muted-foreground">
                Set a column to Open or Closed to give the header an open/close button. Open columns hide while the group is closed; Closed columns show only then.
              </p>
              <div className={`${ROW} h-6 text-[11px] text-muted-foreground`} aria-hidden>
                <span>Column</span>
                <span>Shows</span>
              </div>
              <ul className="m-0 list-none p-0" aria-label="Columns in the group">
                {members.map((id) => (
                  <li key={id} className={ROW}>
                    <button
                      type="button"
                      className="min-w-0 truncate text-left text-xs outline-none hover:underline focus-visible:underline"
                      title={`Customize ${name(id)}`}
                      onClick={() => onSelectColumn(id)}
                    >
                      {name(id)}
                    </button>
                    <ToggleGroup
                      type="single"
                      className="w-full"
                      aria-label={`When ${name(id)} shows`}
                      value={showOf(id)}
                      onValueChange={(v) => v && controller.apply({ op: 'group.setShow', group, column: id, show: v as Show })}
                    >
                      {GROUP_SHOWS.map((s) => (
                        <ToggleGroupItem
                          key={s}
                          value={s}
                          className="flex-1"
                          disabled={s !== showOf(id) && !allowed(id, s)}
                          title={s !== showOf(id) && !allowed(id, s) ? `Another column must show while the group is ${s === 'open' ? 'closed' : 'open'}` : SHOW_TITLES[s]}
                        >
                          {SHOW_LABELS[s]}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${name(id)} from the group`}
                      title="Remove from the group"
                      onClick={() => controller.apply({ op: 'group.setChildren', group, columns: g.columns.filter((c) => c !== id) })}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
              {others.length > 0 && (
                <Select key={g.columns.join()} onValueChange={(id) => controller.apply({ op: 'group.setChildren', group, columns: [...g.columns, id] })}>
                  <SelectTrigger aria-label="Add a column to the group" className="mt-2 h-7 w-full justify-start gap-1.5 text-xs text-muted-foreground">
                    <Plus className="size-3.5" aria-hidden />
                    <SelectValue placeholder="Add column" />
                  </SelectTrigger>
                  <SelectContent>
                    {others.map((c) => {
                      const from = groupOf(layout, c.id);
                      return (
                        <SelectItem key={c.id} value={c.id}>
                          {name(c.id)}
                          {from && <span className="text-muted-foreground"> · moves from {layout.groups![from]!.label}</span>}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              )}
              {collapsible && (
                <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[11px]" aria-label="What shows">
                  <dt className="text-muted-foreground">While open</dt>
                  <dd className="m-0 truncate">{shownWhen('open').join(', ')}</dd>
                  <dt className="text-muted-foreground">While closed</dt>
                  <dd className="m-0 truncate">{shownWhen('closed').join(', ')}</dd>
                </dl>
              )}
            </Section>

            <Section title="Behaviour">
              <FieldRow label="Keep together" changed={!!g.keepTogether} onReset={() => controller.apply({ op: 'group.setKeepTogether', group, keepTogether: false })}>
                <Switch aria-label="Keep together" checked={!!g.keepTogether} onCheckedChange={(on) => controller.apply({ op: 'group.setKeepTogether', group, keepTogether: on })} />
                <span className="text-xs text-muted-foreground">Columns can’t be dragged out</span>
              </FieldRow>
            </Section>
          </TabsContent>

          <TabsContent value="header">
            <TextSections value={g.format} onPatch={style} what="group" />
          </TabsContent>
        </Tabs>
      </div>

      <EditorFooter>
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => controller.apply({ op: 'group.remove', group })}>
          <Ungroup /> Ungroup
        </Button>
        <span className="flex-1" />
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}
