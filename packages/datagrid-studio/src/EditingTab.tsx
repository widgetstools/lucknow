import { EDITOR_TYPES, type EditCheck, type EditorSettings, type EditorType, type EditingSettings, type LayoutController } from '@widgetstools/grid-config';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { CommitInput } from './composites/commit-input';
import { ExprField } from './composites/expr-field';
import { FieldRow, Section } from './composites/field-row';
import { nextId } from './RulesPanel';
import type { InspectorColumn, StudioExpressions } from './types';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip } from './ui/tooltip';

type Who = 'set' | 'never' | 'always' | 'when';
const whoOf = (e: EditingSettings['editable']): Who => (e === undefined ? 'set' : e === false ? 'never' : e === true ? 'always' : 'when');

const EDITOR_LABELS: Record<EditorType, string> = { text: 'Text', number: 'Number', date: 'Date', select: 'List of choices', checkbox: 'Checkbox' };
const DEFAULT = 'default';
const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
const text = (n: number | undefined) => (n === undefined ? '' : String(n));

/**
 * A column's editing: who can edit its cells (while the toolbar's Edit switch is on), the editor
 * they get, and checks on a new value that block it or warn once it is in.
 */
export function EditingTab({ controller, column, expressions }: { controller: LayoutController; column: InspectorColumn; expressions: StudioExpressions }) {
  const colId = column.id;
  const editing = controller.layout.columns[colId]?.editing ?? {};
  const columns = [colId];
  const [who, setWho] = useState<Who>(whoOf(editing.editable));
  // Follows the layout (undo included); “When…” shows the field before there is a condition.
  useEffect(() => setWho(whoOf(editing.editable)), [editing.editable]);
  const pickWho = (w: Who) => {
    setWho(w);
    if (w === 'when') return;
    controller.apply({ op: 'editing.setEditable', columns, editable: w === 'set' ? null : w === 'always' });
  };
  const setEditor = (editor: EditorSettings | null) => {
    if (editor && editor.min !== undefined && editor.max !== undefined && editor.min > editor.max) return;
    const clean = editor && (Object.fromEntries(Object.entries(editor).filter(([, v]) => v !== undefined)) as EditorSettings);
    controller.apply({ op: 'editing.setEditor', columns, editor: clean });
  };
  const editor = editing.editor;
  const checks = editing.checks ?? [];
  const addCheck = () => {
    const id = nextId('check', (x) => checks.some((c) => c.id === x));
    const numeric = column.type == null || column.type === 'number';
    const check = numeric ? { when: `[${column.name}] < 0`, message: `${column.name} can’t be negative` } : { when: `ISBLANK([${column.name}])`, message: `${column.name} can’t be empty` };
    controller.apply({ op: 'editing.addCheck', column: colId, check: { id, ...check, action: 'block' } });
  };

  return (
    <>
      <Section title="Who can edit">
        <FieldRow label="Cells" changed={editing.editable !== undefined} onReset={() => pickWho('set')}>
          <ToggleGroup type="single" aria-label="Who can edit" value={who === 'set' ? '' : who} onValueChange={(v) => pickWho((v || 'set') as Who)}>
            <ToggleGroupItem value="never">Never</ToggleGroupItem>
            <ToggleGroupItem value="always">Always</ToggleGroupItem>
            <ToggleGroupItem value="when">When…</ToggleGroupItem>
          </ToggleGroup>
        </FieldRow>
        {who === 'when' && (
          <div className="pb-1 pt-1.5">
            <ExprField
              label="Rows that can be edited"
              value={typeof editing.editable === 'string' ? editing.editable : ''}
              onApply={(src) => controller.apply({ op: 'editing.setEditable', columns, editable: src })}
              expressions={expressions}
              placeholder='[Status] = "NEW"'
              describe={(src) => {
                const c = expressions.count(src);
                return `${c.matches.toLocaleString()} of ${c.rows.toLocaleString()} rows can be edited now`;
              }}
            />
          </div>
        )}
        <p className="m-0 pt-1 text-[11px] text-muted-foreground">{who === 'set' && 'As the grid sets it. '}Cells can only be edited while Edit is on in the toolbar.</p>
      </Section>

      <Section title="Editor">
        <FieldRow label="Type" changed={!!editor} onReset={() => setEditor(null)}>
          <Select value={editor?.type ?? DEFAULT} onValueChange={(v) => setEditor(v === DEFAULT ? null : { type: v as EditorType })}>
            <SelectTrigger aria-label="Editor type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>For the column’s type</SelectItem>
              {EDITOR_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {EDITOR_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldRow>
        {editor?.type === 'number' && (
          <>
            {(['min', 'max', 'step'] as const).map((k) => (
              <FieldRow key={k} label={{ min: 'Lowest', max: 'Highest', step: 'Step' }[k]}>
                <CommitInput
                  aria-label={`${k === 'min' ? 'Lowest' : k === 'max' ? 'Highest' : 'Step'} value`}
                  inputMode="decimal"
                  className="font-mono"
                  value={text(editor[k])}
                  placeholder="None"
                  onCommit={(v) => setEditor({ ...editor, [k]: num(v) })}
                />
              </FieldRow>
            ))}
            {editor.min !== undefined && editor.max !== undefined && editor.min > editor.max && <p className="m-0 text-xs text-destructive">The lowest value is above the highest.</p>}
          </>
        )}
        {editor?.type === 'select' && (
          <FieldRow label="Choices">
            <CommitInput
              aria-label="Choices"
              value={(editor.values ?? []).join(', ')}
              placeholder="NEW, FILLED, CANCELLED"
              onCommit={(v) => {
                const values = [
                  ...new Set(
                    v
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  ),
                ];
                setEditor({ ...editor, values: values.length ? values : undefined });
              }}
            />
          </FieldRow>
        )}
        {editor?.type === 'text' && (
          <FieldRow label="Most characters">
            <CommitInput
              aria-label="Most characters"
              inputMode="numeric"
              className="font-mono"
              value={text(editor.maxLength)}
              placeholder="No limit"
              onCommit={(v) => setEditor({ ...editor, maxLength: num(v) === undefined ? undefined : Math.max(1, Math.round(num(v)!)) })}
            />
          </FieldRow>
        )}
      </Section>

      <Section
        title="Checks on a new value"
        aside={
          <Button variant="ghost" size="sm" onClick={addCheck}>
            <Plus /> Add check
          </Button>
        }
      >
        {checks.length ? (
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {checks.map((c) => (
              <CheckRow key={c.id} check={c} column={column} expressions={expressions} controller={controller} />
            ))}
          </ol>
        ) : (
          <p className="m-0 text-xs text-muted-foreground">Add a check to stop bad values, such as a price above a limit, or to warn about unusual ones.</p>
        )}
      </Section>
    </>
  );
}

function CheckRow({ check, column, expressions, controller }: { check: EditCheck; column: InspectorColumn; expressions: StudioExpressions; controller: LayoutController }) {
  const update = (patch: Partial<Omit<EditCheck, 'id'>>) => controller.apply({ op: 'editing.updateCheck', column: column.id, id: check.id, patch });
  return (
    <li className="flex flex-col gap-1.5 rounded-[var(--radius)] border border-border p-2" aria-label={`Check: ${check.message}`}>
      <ExprField label="Bad value when" value={check.when} onApply={(when) => update({ when })} expressions={expressions} placeholder={`[${column.name}] <= 0`} />
      <div className="flex items-center gap-1.5">
        <ToggleGroup type="single" aria-label="What the check does" value={check.action} onValueChange={(v) => v && update({ action: v as EditCheck['action'] })}>
          <ToggleGroupItem value="block">Block</ToggleGroupItem>
          <ToggleGroupItem value="warn">Warn</ToggleGroupItem>
        </ToggleGroup>
        <CommitInput aria-label="Message" className="flex-1" maxLength={300} value={check.message} onCommit={(v) => v.trim() && update({ message: v.trim() })} />
        <Tooltip content="Remove check">
          <Button variant="ghost" size="icon" aria-label="Remove check" onClick={() => controller.apply({ op: 'editing.removeCheck', column: column.id, id: check.id })}>
            <Trash2 />
          </Button>
        </Tooltip>
      </div>
    </li>
  );
}
