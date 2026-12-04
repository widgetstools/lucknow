import type { LayoutController, Rule, RuleTarget } from '@widgetstools/grid-config';
import { ArrowLeft, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { CommitInput } from './composites/commit-input';
import { TextSections } from './composites/editor-fields';
import { ExpressionEditor, ExprStatus } from './composites/expression-editor';
import { FieldRow, Section } from './composites/field-row';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import { cn } from './lib/utils';
import type { InspectorColumn, StudioExpressions } from './types';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Switch } from './ui/switch';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip } from './ui/tooltip';

const TARGETS: Record<RuleTarget, string> = { cells: 'Cells', row: 'Whole row', header: 'Header' };
const fmt = new Intl.NumberFormat();

/** The next free id with a prefix: rule-1, rule-2, … */
export const nextId = (prefix: string, taken: (id: string) => boolean) => {
  let n = 1;
  while (taken(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
};

/** Re-renders every `ms`, so live counts follow the rows. */
export function useTick(ms: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
  return tick;
}

/** Rules, checked top to bottom: switch each on or off, reorder with Alt+↑ / Alt+↓, see what each matches now. */
export function RuleList({ controller, expressions, selected, onSelect }: { controller: LayoutController; expressions?: StudioExpressions; selected: string | null; onSelect: (id: string) => void }) {
  const rules = controller.layout.rules ?? [];
  const tick = useTick(1000);
  const counts = useMemo(
    () => new Map(rules.map((r) => [r.id, r.off || !expressions || r.target === 'header' ? null : expressions.status('rule', r.id)?.ok ? expressions.count(r.when).matches : undefined])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rules, expressions, tick],
  );
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const add = () => {
    const id = nextId('rule', (x) => rules.some((r) => r.id === x));
    controller.apply({ op: 'rule.add', rule: { id, name: `Rule ${id.slice(5)}`, target: 'row', when: 'TRUE', style: {} } });
    onSelect(id);
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const to = i + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= rules.length) return;
    const ids = rules.map((r) => r.id);
    ids.splice(to, 0, ...ids.splice(i, 1));
    controller.apply({ op: 'rule.reorder', ids });
    requestAnimationFrame(() => items.current[to]?.focus());
  };

  return (
    <>
      <EditorHeader>
        <h3 className="m-0 flex-1 px-1 text-xs font-medium">Rules, checked top to bottom</h3>
        <Button variant="outline" size="sm" onClick={add}>
          <Plus /> New rule
        </Button>
      </EditorHeader>
      {rules.length ? (
        <ul aria-label="Rules" className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-2">
          {rules.map((r, i) => {
            const count = counts.get(r.id);
            return (
              <li
                key={r.id}
                ref={(el) => void (items.current[i] = el)}
                tabIndex={0}
                aria-label={`${r.name}, ${TARGETS[r.target]}, ${r.off ? 'off' : 'on'}, position ${i + 1} of ${rules.length}. Alt+arrow keys move it.`}
                aria-current={r.id === selected || undefined}
                onKeyDown={(e) => (e.key === 'Enter' ? onSelect(r.id) : onKey(e, i))}
                onClick={() => onSelect(r.id)}
                className={cn(
                  'grid h-8 cursor-default grid-cols-[28px_minmax(0,1fr)_72px_56px] items-center gap-2 rounded-[var(--radius)] px-1.5 text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50',
                  r.id === selected && 'bg-muted',
                  r.off && 'text-muted-foreground',
                )}
              >
                <Switch aria-label={`${r.name} on`} checked={!r.off} onClick={(e) => e.stopPropagation()} onCheckedChange={(on) => controller.apply({ op: 'rule.toggle', id: r.id, on })} />
                <span className="truncate">{r.name}</span>
                <span className="truncate text-muted-foreground">{TARGETS[r.target]}</span>
                <span className="text-right font-mono tabular-nums text-muted-foreground">
                  {r.off ? 'off' : count === undefined ? <span className="text-destructive">error</span> : count === null ? '' : fmt.format(count)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
          <p className="m-0">Rules color cells, rows or headers when a condition holds, such as large sells or stale prices.</p>
          <Button size="sm" onClick={add}>
            <Plus /> New rule
          </Button>
        </div>
      )}
    </>
  );
}

/** One rule: where it applies, when (an expression with a live match count), its style, and whether it stops later rules. */
export function RuleEditor({
  controller,
  rule,
  columns,
  expressions,
  onBack,
  onClose,
}: {
  controller: LayoutController;
  rule: Rule;
  columns: readonly InspectorColumn[];
  expressions?: StudioExpressions;
  onBack: () => void;
  onClose: () => void;
}) {
  const update = (patch: Parameters<typeof updateOp>[1]) => controller.apply(updateOp(rule.id, patch));
  const [draft, setDraft] = useState(rule.when);
  useEffect(() => setDraft(rule.when), [rule.id, rule.when]);
  const result = useMemo(() => (expressions && draft.trim() ? expressions.check(draft) : undefined), [expressions, draft]);
  const tick = useTick(1000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const count = useMemo(() => (result?.ok && rule.target !== 'header' ? expressions!.count(draft) : null), [result, tick, rule.target]);
  const canApply = draft !== rule.when && !!result?.ok;
  const apply = () => canApply && update({ when: draft.trim() });
  const index = (controller.layout.rules ?? []).findIndex((r) => r.id === rule.id);

  return (
    <>
      <EditorHeader>
        <Tooltip content="Back to columns">
          <Button variant="ghost" size="icon" aria-label="Back to columns" onClick={onBack}>
            <ArrowLeft />
          </Button>
        </Tooltip>
        <CommitInput
          aria-label="Rule name"
          value={rule.name}
          maxLength={100}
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
        <Section title="Applies to">
          <FieldRow label="Target">
            <ToggleGroup type="single" aria-label="Rule target" value={rule.target} onValueChange={(v) => v && update({ target: v as RuleTarget })}>
              {(Object.keys(TARGETS) as RuleTarget[]).map((t) => (
                <ToggleGroupItem key={t} value={t}>
                  {TARGETS[t]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FieldRow>
          {rule.target !== 'row' && <ColumnsField columns={columns} value={rule.columns ?? []} onChange={(ids) => update({ columns: ids.length ? ids : null })} />}
        </Section>

        <Section title="When" aside={canApply && <span className="text-[11px] text-muted-foreground">{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'}Enter applies</span>}>
          {expressions ? (
            <div className="flex flex-col gap-2">
              <ExpressionEditor
                label="Condition"
                value={draft}
                onChange={setDraft}
                onSubmit={apply}
                check={(src) => expressions.check(src)}
                columns={() => expressions.columns()}
                placeholder='[Notional] >= 1000000 AND [Side] = "SELL"'
              />
              <div className="flex min-h-6 items-center gap-2">
                <div className="flex-1">
                  <ExprStatus result={result}>
                    {count && `matches ${fmt.format(count.matches)} of ${fmt.format(count.rows)} rows`}
                    {result?.ok && rule.target === 'header' && 'checked against the whole book'}
                  </ExprStatus>
                </div>
                {draft !== rule.when && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setDraft(rule.when)}>
                      Revert
                    </Button>
                    <Button size="sm" disabled={!canApply} onClick={apply}>
                      Apply
                    </Button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="m-0 font-mono text-xs">{rule.when}</p>
          )}
        </Section>

        <TextSections value={rule.style} onPatch={(style) => update({ style })} what={rule.target === 'header' ? 'header' : 'cell'} />

        <Section title="Then">
          <FieldRow label="Stop">
            <Switch aria-label="Stop checking later rules" checked={!!rule.stop} onCheckedChange={(stop) => update({ stop })} />
            <span className="text-xs text-muted-foreground">Stop checking later rules where this matches</span>
          </FieldRow>
        </Section>
      </div>

      <EditorFooter>
        <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => controller.apply({ op: 'rule.remove', id: rule.id })}>
          <Trash2 /> Delete rule
        </Button>
        <span className="flex-1 text-right text-xs text-muted-foreground">
          {index === 0 ? 'First' : `Number ${index + 1}`} of {controller.layout.rules?.length}
        </span>
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}

const updateOp = (id: string, patch: { name?: string; target?: RuleTarget; columns?: string[] | null; when?: string; style?: object; stop?: boolean }) => ({ op: 'rule.update' as const, id, patch });

function ColumnsField({ columns, value, onChange }: { columns: readonly InspectorColumn[]; value: readonly string[]; onChange: (ids: string[]) => void }) {
  const names = value.map((id) => columns.find((c) => c.id === id)?.name ?? id);
  return (
    <FieldRow label="Columns" changed={value.length > 0} onReset={() => onChange([])}>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" aria-label="Columns styled" className="w-full justify-between font-normal">
            <span className="truncate">{names.length ? names.join(', ') : 'Pick columns'}</span>
            <ChevronDown className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="max-h-72 w-56 overflow-y-auto p-1">
          {columns.map((c) => {
            const on = value.includes(c.id);
            return (
              <label key={c.id} className="flex h-7 items-center gap-2 rounded-[var(--radius)] px-2 text-xs hover:bg-muted">
                <Checkbox checked={on} onCheckedChange={() => onChange(on ? value.filter((v) => v !== c.id) : [...value, c.id])} />
                {c.name}
              </label>
            );
          })}
        </PopoverContent>
      </Popover>
    </FieldRow>
  );
}
