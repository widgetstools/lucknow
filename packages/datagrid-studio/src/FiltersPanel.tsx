import { TEXT_COLORS, type LayoutController, type View } from '@widgetstools/grid-config';
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react';
import { useMemo } from 'react';

import { ColorField } from './composites/color-field';
import { CommitInput } from './composites/commit-input';
import { ExprField } from './composites/expr-field';
import { FieldRow, Section } from './composites/field-row';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import { cn } from './lib/utils';
import { Matches, nextId, useTick } from './RulesPanel';
import type { StudioExpressions } from './types';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';

const fmt = new Intl.NumberFormat();
const COLORS = TEXT_COLORS.filter((s) => s.value);
const save = (controller: LayoutController, view: View) => controller.apply({ op: 'view.save', view });

/** Saved filters, as the grid shows them as pills: each with its live count. */
export function FilterList({ controller, expressions, selected, onSelect }: { controller: LayoutController; expressions: StudioExpressions; selected: string | null; onSelect: (id: string) => void }) {
  const views = controller.layout.views ?? [];
  const tick = useTick(1000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => new Map(views.map((v) => [v.id, expressions.check(v.when).ok ? expressions.count(v.when).matches : undefined])), [views, expressions, tick]);
  const add = () => {
    const id = nextId('view', (x) => views.some((v) => v.id === x));
    save(controller, { id, name: `Filter ${id.slice(5)}`, when: 'TRUE' });
    onSelect(id);
  };

  return (
    <>
      <EditorHeader>
        <h3 className="m-0 flex-1 px-1 text-xs font-medium">Saved filters, as pills</h3>
        <Button variant="outline" size="sm" onClick={add}>
          <Plus /> New filter
        </Button>
      </EditorHeader>
      {views.length ? (
        <ul aria-label="Saved filters" className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-2">
          {views.map((v) => {
            const count = counts.get(v.id);
            return (
              <li
                key={v.id}
                tabIndex={0}
                aria-current={v.id === selected || undefined}
                onKeyDown={(e) => e.key === 'Enter' && onSelect(v.id)}
                onClick={() => onSelect(v.id)}
                className={cn(
                  'grid h-8 cursor-default grid-cols-[12px_minmax(0,1fr)_56px] items-center gap-2 rounded-[var(--radius)] px-1.5 text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50',
                  v.id === selected && 'bg-muted',
                )}
              >
                <span aria-hidden="true" className="size-2 rounded-full bg-muted-foreground" style={v.color ? { background: v.color } : undefined} />
                <span className="truncate">{v.name}</span>
                <span className="text-right font-mono tabular-nums text-muted-foreground">{count === undefined ? <span className="text-destructive">error</span> : fmt.format(count)}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <p className="m-0">A saved filter shows as a pill over the grid with its live count; one click shows only its rows.</p>
          <Button size="sm" onClick={add}>
            <Plus /> New filter
          </Button>
        </div>
      )}
    </>
  );
}

/** One saved filter: its name, pill color and condition (built or typed, with a live count). */
export function FilterEditor({
  controller,
  view,
  expressions,
  onBack,
  onClose,
}: {
  controller: LayoutController;
  view: View;
  expressions: StudioExpressions;
  onBack: () => void;
  onClose: () => void;
}) {
  const update = (patch: Partial<View>) => {
    const next: View = { ...view, ...patch };
    if (!next.color) delete next.color;
    save(controller, next);
  };
  useTick(1000);

  return (
    <>
      <EditorHeader>
        <Tooltip content="Back to columns">
          <Button variant="ghost" size="icon" aria-label="Back to columns" onClick={onBack}>
            <ArrowLeft />
          </Button>
        </Tooltip>
        <CommitInput
          aria-label="Filter name"
          value={view.name}
          maxLength={60}
          className="h-7 flex-1 border-transparent bg-transparent text-sm font-semibold"
          onCommit={(v) => v.trim() && update({ name: v.trim() })}
        />
        <Tooltip content="Close (Esc)">
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </Tooltip>
      </EditorHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Section title="Shows rows when">
          <ExprField
            label="Condition"
            value={view.when}
            onApply={(when) => update({ when })}
            expressions={expressions}
            placeholder='[Status] IN ("NEW", "PARTIALLY_FILLED")'
            builder
            describe={(src) => <Matches src={src} expressions={expressions} />}
          />
        </Section>
        <Section title="Pill">
          <FieldRow label="Color" changed={!!view.color} onReset={() => update({ color: undefined })}>
            <ColorField label="Pill color" value={view.color} swatches={COLORS} onChange={(color) => update({ color })} />
          </FieldRow>
        </Section>
      </div>

      <EditorFooter>
        <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => controller.apply({ op: 'view.remove', id: view.id })}>
          <Trash2 /> Delete filter
        </Button>
        <span className="flex-1" />
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}
