import type { LayoutController, TextPatch } from '@widgetstools/grid-config';
import { Layers, Ungroup, X } from 'lucide-react';
import { useId } from 'react';

import { CommitInput } from './composites/commit-input';
import { TextSections } from './composites/editor-fields';
import { FieldRow, Section } from './composites/field-row';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import type { InspectorColumn } from './types';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Switch } from './ui/switch';

/**
 * One column group: its label and header look (the same fields as a column header), whether it
 * keeps its columns together and what it hides when closed, and its member columns.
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
  const g = controller.layout.groups?.[groupId];
  if (!g) return null;
  const group = groupId;
  const name = (id: string) => controller.layout.columns[id]?.header?.label ?? columns.find((c) => c.id === id)?.name ?? id;
  // Members in the grid's order.
  const members = columns.filter((c) => g.columns.includes(c.id)).map((c) => c.id);
  const hidden = g.whenClosed ?? [];
  const style = (patch: TextPatch) => controller.apply({ op: 'group.style', group, patch });
  const setHidden = (ids: string[]) => controller.apply({ op: 'group.setCollapsible', group, whenClosed: ids.length ? ids : null });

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
        <Section title="Label">
          <FieldRow label="Text" htmlFor={labelId}>
            <CommitInput id={labelId} value={g.label} maxLength={100} onCommit={(v) => v.trim() && controller.apply({ op: 'group.rename', group, label: v.trim() })} />
          </FieldRow>
        </Section>
        <TextSections value={g.format} onPatch={style} what="group" />
        <Section title="Behaviour">
          <FieldRow label="Keep together" changed={!!g.keepTogether} onReset={() => controller.apply({ op: 'group.setKeepTogether', group, keepTogether: false })}>
            <Switch aria-label="Keep together" checked={!!g.keepTogether} onCheckedChange={(on) => controller.apply({ op: 'group.setKeepTogether', group, keepTogether: on })} />
            <span className="text-xs text-muted-foreground">Columns can’t be dragged out</span>
          </FieldRow>
          <FieldRow label="Collapsible" changed={hidden.length > 0} onReset={() => setHidden([])}>
            <Switch
              aria-label="Collapsible"
              checked={hidden.length > 0}
              disabled={members.length < 2}
              // Turned on, the group shows its first column while closed and hides the rest.
              onCheckedChange={(on) => setHidden(on ? members.slice(1) : [])}
            />
            <span className="text-xs text-muted-foreground">{members.length < 2 ? 'Needs two columns' : 'Open and close from the header'}</span>
          </FieldRow>
          {hidden.length > 0 && (
            <div role="group" aria-label="Hidden when closed" className="ml-[92px] flex flex-col gap-1 py-1">
              <span className="text-[11px] text-muted-foreground">Hidden when closed</span>
              {members.map((id) => {
                const on = hidden.includes(id);
                // At least one column stays when the group is closed.
                const last = !on && members.length - hidden.length === 1;
                return (
                  <label key={id} className="flex items-center gap-2 text-xs">
                    <Checkbox checked={on} disabled={last} onCheckedChange={(c) => setHidden(c === true ? [...hidden, id] : hidden.filter((h) => h !== id))} />
                    {name(id)}
                  </label>
                );
              })}
            </div>
          )}
        </Section>
        <Section title="Columns">
          <ul className="m-0 flex list-none flex-col p-0" aria-label="Columns in the group">
            {members.map((id) => (
              <li key={id} className="flex h-7 items-center gap-2">
                <button type="button" className="min-w-0 flex-1 truncate text-left text-xs outline-none hover:underline focus-visible:underline" onClick={() => onSelectColumn(id)}>
                  {name(id)}
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${name(id)} from the group`}
                  onClick={() => controller.apply({ op: 'group.setChildren', group, columns: g.columns.filter((c) => c !== id) })}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </Section>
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
