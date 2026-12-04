import { ExprError, type LayoutController } from '@widgetstools/grid-config';
import { ArrowLeft, Trash2, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import { ExpressionEditor, ExprStatus } from './composites/expression-editor';
import { FieldRow, Section } from './composites/field-row';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import { nextId } from './RulesPanel';
import type { InspectorColumn, StudioExpressions } from './types';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Tooltip } from './ui/tooltip';

const show = (v: unknown) =>
  v instanceof ExprError
    ? v.code
    : typeof v === 'number'
      ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(v)
      : v == null || v === ''
        ? '—'
        : typeof v === 'boolean'
          ? v
            ? 'TRUE'
            : 'FALSE'
          : String(v);

/**
 * A calculated column: its name, where it goes (when new) and its formula, with the result type
 * and the formula's value in the first rows before anything changes. It sorts, filters and groups
 * like any other column; its look is set in the column editor like any other.
 */
export function CalculatedEditor({
  controller,
  id,
  after,
  columns,
  expressions,
  onDone,
  onBack,
  onClose,
}: {
  controller: LayoutController;
  /** The column edited, or null for a new one. */
  id: string | null;
  after?: string;
  columns: readonly InspectorColumn[];
  expressions: StudioExpressions;
  /** After adding or saving: the column, to show it in the column editor. */
  onDone: (id: string) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const calc = id ? controller.layout.calculated?.[id] : undefined;
  const [name, setName] = useState(calc?.name ?? '');
  const [expression, setExpression] = useState(calc?.expression ?? '');
  const [place, setPlace] = useState(after ?? columns[columns.length - 1]?.id ?? '');
  const nameId = useId();
  const result = useMemo(() => (expression.trim() ? expressions.check(expression) : undefined), [expressions, expression]);
  const rows = useMemo(() => (result?.ok ? expressions.preview(expression, 3) : []), [expressions, expression, result]);
  const taken = columns.some((c) => c.id !== id && c.name.toLowerCase() === name.trim().toLowerCase());
  const changed = !calc || calc.name !== name.trim() || calc.expression !== expression.trim();
  const ready = !!name.trim() && !taken && !!result?.ok && changed;

  const save = () => {
    if (!ready) return;
    if (calc && id) {
      controller.apply({ op: 'calc.update', id, name: name.trim(), expression: expression.trim() });
      onDone(id);
    } else {
      const newId = nextId('calc', (x) => !!controller.layout.calculated?.[x] || columns.some((c) => c.id === x));
      controller.apply({ op: 'calc.add', id: newId, name: name.trim(), expression: expression.trim(), after: place || undefined });
      onDone(newId);
    }
  };

  return (
    <>
      <EditorHeader>
        <Tooltip content="Back to columns">
          <Button variant="ghost" size="icon" aria-label="Back to columns" onClick={onBack}>
            <ArrowLeft />
          </Button>
        </Tooltip>
        <h3 className="m-0 flex-1 truncate px-1 text-sm font-semibold">{calc ? `Formula of ${calc.name}` : 'Add calculated column'}</h3>
        <Tooltip content="Close (Esc)">
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </Tooltip>
      </EditorHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section title="Column">
          <FieldRow label="Name" htmlFor={nameId}>
            <Input id={nameId} value={name} maxLength={100} placeholder="Book share" aria-invalid={taken || undefined} onChange={(e) => setName(e.target.value)} />
          </FieldRow>
          {taken && <p className="m-0 pl-[92px] text-xs text-destructive">Another column has this name.</p>}
          {!calc && (
            <FieldRow label="After">
              <Select value={place} onValueChange={setPlace}>
                <SelectTrigger aria-label="Place after">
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
            </FieldRow>
          )}
        </Section>

        <Section title="Formula">
          <div className="flex flex-col gap-2">
            <ExpressionEditor
              label="Formula"
              value={expression}
              onChange={setExpression}
              onSubmit={save}
              check={(src) => expressions.check(src)}
              columns={() => expressions.columns()}
              placeholder="[Notional] / SUM([Notional])"
            />
            <ExprStatus result={result} />
          </div>
        </Section>

        {rows.length > 0 && (
          <Section title="Preview">
            <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-xs">
              {rows.map((r, i) => (
                <div key={i} className="contents">
                  <dt className="truncate text-muted-foreground">{r.label}</dt>
                  <dd className={`m-0 text-right font-mono tabular-nums ${r.value instanceof ExprError ? 'text-destructive' : ''}`}>{show(r.value)}</dd>
                </div>
              ))}
            </dl>
            <p className="m-0 mt-2 text-[11px] text-muted-foreground">The first rows the grid shows.</p>
          </Section>
        )}
      </div>

      <EditorFooter>
        {calc && id && (
          <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => (controller.apply({ op: 'calc.remove', id }), onBack())}>
            <Trash2 /> Delete column
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" onClick={onBack}>
          Cancel
        </Button>
        <Button disabled={!ready} onClick={save}>
          {calc ? 'Save formula' : 'Add column'}
        </Button>
      </EditorFooter>
    </>
  );
}
