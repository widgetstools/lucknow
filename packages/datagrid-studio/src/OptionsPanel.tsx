import type { LayoutController, Op, OptionValue } from '@widgetstools/grid-config';
import { MOST_USED, OPTION_CATALOGUE, searchOptions, type OptionInfo } from '@widgetstools/grid-config/options';
import { RotateCcw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Appearance } from './Appearance';
import { CommitInput } from './composites/commit-input';
import { ExprField } from './composites/expr-field';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import { cn } from './lib/utils';
import type { StudioExpressions, StudioGridOptions } from './types';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from './ui/alert-dialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip } from './ui/tooltip';

type View = 'all' | 'changed' | 'used' | 'appearance';
const UNSET = '\u0000unset';
/** Core first, then modules by name; in each, what can be edited here before what is set in code. */
const groupKey = (o: OptionInfo) => (o.group === 'Core' ? '' : o.group);
const fixed = (o: OptionInfo) => o.kind === 'code' || o.kind === 'managed';

/**
 * Every current AG Grid option, from the generated catalogue: search by name or description, see
 * the ones the layout changed or the most used, and edit each by its type. An option the grid only
 * reads at creation asks first, since changing it makes the grid again (rows and state are kept).
 */
export function OptionsPanel({
  controller,
  grid,
  expressions,
  focus,
  onClose,
}: {
  controller: LayoutController;
  grid: StudioGridOptions;
  expressions?: StudioExpressions;
  /** An option to show first, from the palette. */
  focus?: string;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(focus ?? '');
  const [view, setView] = useState<View>('all');
  const [pending, setPending] = useState<{ op: Op; name: string } | null>(null);
  useEffect(() => setQuery(focus ?? ''), [focus]);
  const set = controller.layout.options ?? {};
  const changed = Object.keys(set);

  const shown = useMemo(() => {
    const pool =
      view === 'changed' ? OPTION_CATALOGUE.filter((o) => Object.hasOwn(set, o.name)) : view === 'used' ? MOST_USED.map((n) => OPTION_CATALOGUE.find((o) => o.name === n)!) : OPTION_CATALOGUE;
    if (query.trim()) return searchOptions(query, pool);
    return view === 'used' ? pool : [...pool].sort((a, b) => groupKey(a).localeCompare(groupKey(b)) || +fixed(a) - +fixed(b) || a.name.localeCompare(b.name));
  }, [query, view, set]);

  const apply = (info: OptionInfo, op: Op) => (info.initial ? setPending({ op, name: info.name }) : controller.apply(op));
  const onSet = (info: OptionInfo, value: OptionValue) => apply(info, { op: 'options.set', name: info.name, value });
  const onReset = (info: OptionInfo) => apply(info, { op: 'options.reset', names: [info.name] });
  const grouped = !query.trim() && view !== 'used';

  return (
    <>
      <EditorHeader>
        <h3 className="m-0 flex-1 px-2 text-sm font-semibold">Grid options</h3>
        <Tooltip content="Close (Esc)">
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </Tooltip>
      </EditorHeader>

      <div className="flex flex-col gap-2 border-b border-border px-4 py-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search grid options" placeholder="row height, pagination, tooltip…" className="pl-7" value={query} onChange={(e) => (setQuery(e.target.value), view === 'appearance' && setView('all'))} data-autofocus />
        </div>
        <ToggleGroup type="single" aria-label="Which options" value={view} onValueChange={(v) => v && setView(v as View)}>
          <ToggleGroupItem value="all">All {OPTION_CATALOGUE.length}</ToggleGroupItem>
          <ToggleGroupItem value="changed">Changed {changed.length}</ToggleGroupItem>
          <ToggleGroupItem value="used">Most used</ToggleGroupItem>
          <ToggleGroupItem value="appearance">Appearance</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {view === 'appearance' ? (
        <Appearance controller={controller} />
      ) : (
      <ul aria-label="Grid options" className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0">
        {shown.map((o, i) => (
          <li key={o.name}>
            {grouped && o.group !== shown[i - 1]?.group && (
              <h4 className="sticky top-0 z-10 m-0 border-b border-border bg-card px-4 py-1.5 text-[11px] font-medium text-muted-foreground">{o.group}</h4>
            )}
            <OptionRow info={o} value={set[o.name]} current={grid.value(o.name)} expressions={expressions} onSet={(v) => onSet(o, v)} onReset={() => onReset(o)} />
          </li>
        ))}
        {!shown.length && (
          <li className="p-6 text-center text-xs text-muted-foreground">{view === 'changed' && !query ? 'This layout changes no grid options yet.' : 'No option matches. Try other words.'}</li>
        )}
      </ul>
      )}

      <EditorFooter>
        <span className="flex-1 text-xs text-muted-foreground">{changed.length ? `${changed.length} set by this layout` : 'All options as the app sets them'}</span>
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>

      <AlertDialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Rebuild the grid?</AlertDialogTitle>
          <AlertDialogDescription>
            The grid only reads <code className="font-mono">{pending?.name}</code> when it is made, so it is made again. Rows, columns, sort, filters and selection are kept; an edit in progress is
            lost.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => pending && controller.apply(pending.op)}>Rebuild grid</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const isPlain = (v: unknown): boolean => v === null || ['string', 'number', 'boolean'].includes(typeof v) || (typeof v === 'object' && Object.values(v as object).every(isPlain));
const summary = (v: unknown) => {
  if (v === undefined) return 'Not set';
  if (typeof v === 'function' || !isPlain(v)) return 'Set in code';
  const text = JSON.stringify(v);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
};

/** One option: its name, what it does, its control by type, and a reset once the layout sets it. */
function OptionRow({
  info,
  value,
  current,
  expressions,
  onSet,
  onReset,
}: {
  info: OptionInfo;
  value: OptionValue | undefined;
  current: unknown;
  expressions?: StudioExpressions;
  onSet: (v: OptionValue) => void;
  onReset: () => void;
}) {
  const isSet = value !== undefined;
  const shown = isSet ? value : current;
  return (
    <div className={cn('flex flex-col gap-1.5 border-b border-border px-4 py-2.5', isSet && 'bg-primary/5')} data-option={info.name}>
      <div className="flex min-h-5 items-center gap-1.5">
        {isSet && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Set by this layout" />}
        <span className={cn('truncate font-mono text-xs', isSet ? 'text-foreground' : 'text-foreground/90')}>{info.name}</span>
        {info.initial && <Badge title="The grid only reads it when it is made: changing it rebuilds the grid">rebuilds grid</Badge>}
        <span className="flex-1" />
        {isSet && (
          <Tooltip content={`Reset ${info.name}`}>
            <button
              type="button"
              aria-label={`Reset ${info.name}`}
              onClick={onReset}
              className="grid size-5 place-items-center rounded-[var(--radius)] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <RotateCcw className="size-3" />
            </button>
          </Tooltip>
        )}
      </div>
      <p className="m-0 line-clamp-2 text-[11px] leading-snug text-muted-foreground" title={info.description}>
        {info.description}
        {info.default && <span className="text-muted-foreground/80"> Default {info.default}.</span>}
      </p>
      <OptionControl info={info} shown={shown} isSet={isSet} expressions={expressions} onSet={onSet} onReset={onReset} />
    </div>
  );
}

function OptionControl({
  info,
  shown,
  isSet,
  expressions,
  onSet,
  onReset,
}: {
  info: OptionInfo;
  shown: unknown;
  isSet: boolean;
  expressions?: StudioExpressions;
  onSet: (v: OptionValue) => void;
  onReset: () => void;
}) {
  const label = info.name;
  switch (info.kind) {
    case 'boolean':
      return <Switch aria-label={label} checked={shown === true} onCheckedChange={(on) => onSet(on)} />;
    case 'number':
    case 'string':
      return (
        <CommitInput
          aria-label={label}
          className={cn('font-mono', info.kind === 'number' && 'w-28')}
          inputMode={info.kind === 'number' ? 'decimal' : undefined}
          placeholder={info.default ?? 'Not set'}
          value={shown === undefined || shown === null ? '' : String(shown)}
          onCommit={(v) => {
            if (!v.trim()) return isSet && onReset();
            if (info.kind === 'string') return onSet(v);
            const n = Number(v);
            if (Number.isFinite(n)) onSet(n);
          }}
        />
      );
    case 'enum': {
      const key = (v: unknown) => (v === undefined ? UNSET : JSON.stringify(v));
      return (
        <Select value={key(shown)} onValueChange={(k) => (k === UNSET ? onReset() : onSet(JSON.parse(k) as OptionValue))}>
          <SelectTrigger aria-label={label} className="w-48 font-mono">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNSET}>Not set{info.default ? ` (${info.default})` : ''}</SelectItem>
            {info.values!.map((v) => (
              <SelectItem key={key(v)} value={key(v)} className="font-mono">
                {String(v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    case 'expression':
      return expressions ? (
        <ExprField
          label={label}
          value={typeof shown === 'string' ? shown : ''}
          onApply={(src) => onSet(src)}
          expressions={expressions}
          placeholder="IF([Qty] > 3000, 36, 28)"
          describe={(src) => {
            const values = expressions.preview(src, 3).map((p) => p.value);
            return values.length ? `first rows: ${values.map((v) => (typeof v === 'number' ? `${v}px` : String(v))).join(', ')}` : null;
          }}
        />
      ) : (
        <span className="font-mono text-xs text-muted-foreground">{summary(shown)}</span>
      );
    case 'json':
      return <JsonControl label={label} shown={shown} onSet={onSet} />;
    default:
      return <span className="text-[11px] text-muted-foreground">{info.note ?? 'A function or component: set it in code.'}</span>;
  }
}

/** An object or list option: its value in short, and a JSON editor on demand. */
function JsonControl({ label, shown, onSet }: { label: string; shown: unknown; onSet: (v: OptionValue) => void }) {
  const editable = shown === undefined || isPlain(shown);
  const text = shown === undefined ? '' : JSON.stringify(shown, null, 2);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => void (draft !== null && area.current?.focus()), [draft !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  if (draft === null) {
    return (
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">{summary(shown)}</code>
        <Button variant="outline" size="sm" disabled={!editable} onClick={() => (setDraft(text), setError(null))}>
          Edit JSON
        </Button>
      </div>
    );
  }
  const apply = () => {
    try {
      onSet(JSON.parse(draft) as OptionValue);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not valid JSON');
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <Textarea ref={area} aria-label={`${label} JSON`} spellCheck={false} rows={6} className="font-mono text-[11px]" value={draft} aria-invalid={!!error} onChange={(e) => setDraft(e.target.value)} />
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
          Cancel
        </Button>
        <Button size="sm" onClick={apply}>
          Apply JSON
        </Button>
      </div>
    </div>
  );
}
