import { applyOp, removals, type AssistantEvent, type Layout, type LayoutController, type Op, type Proposal, type RowExplanation } from '@widgetstools/grid-config';
import { ArrowUp, Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { EditorHeader, StudioShell } from './composites/studio-shell';
import { cn } from './lib/utils';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from './ui/alert-dialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Textarea } from './ui/textarea';

export interface AssistantPanelProps {
  controller: LayoutController;
  /** The grid and layout it talks about: "Orders", "Trader view". */
  title: string;
  layoutName?: string;
  /** Columns the app keeps from the assistant, by name. */
  heldBack: readonly string[];
  /** Sample rows shared with each request. */
  sample: number;
  /** Sends a request with the grid as it is now; events arrive as they come. */
  ask: (request: { prompt: string; history: unknown[] }, onEvent: (e: AssistantEvent) => void, signal: AbortSignal) => Promise<void>;
  /** How many rows a condition holds for now. */
  count: (src: string) => { matches: number; rows: number };
  /** The focused row and the rules that hold for it, or null with no row focused. */
  explainRow: () => RowExplanation | null;
  /** Requests to start from, made from this grid's columns. */
  starters: readonly string[];
  /** Words to send at once, from the command palette. */
  prompt?: string;
  onClose: () => void;
}

type Status = 'previewing' | 'applied' | 'discarded';
type Entry =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string; working?: string; proposal?: Proposal & { on: boolean[]; status: Status } }
  | { kind: 'explain'; row: RowExplanation }
  | { kind: 'error'; text: string };

const WHY = 'Why does this row look like this?';
const conditionOf = (op: Op): string | undefined => {
  const o = op as { rule?: { when?: string; target?: string }; alert?: { when?: string; scope?: string }; view?: { when?: string } };
  if (o.rule && o.rule.target !== 'header') return o.rule.when;
  if (o.alert?.scope === 'row') return o.alert.when;
  return o.view?.when;
};

/**
 * The assistant: ask for a change in words, and it proposes operations that preview in the grid at
 * once. Each change can be left out before applying; Apply keeps them as unsaved changes of the
 * layout, Discard (or closing the panel) puts the layout back. "Why does this row look like this?"
 * is answered here, from the rules that hold for the focused row, without asking the model.
 */
export function AssistantPanel({ controller, title, layoutName, heldBack, sample, ask, count, explainRow, starters, prompt: initial, onClose }: AssistantPanelProps) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const history = useRef<unknown[]>([]);
  const abort = useRef<AbortController | null>(null);
  // The layout before the proposal previewing now, to put back on discard.
  const preview = useRef<{ entry: number; before: Layout; label: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // In braces: scrollIntoView returns a promise in newer browsers, and an effect returns only a clean-up.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [entries]);
  const patch = (i: number, fn: (e: Entry) => Entry) => setEntries((list) => list.map((e, j) => (j === i ? fn(e) : e)));

  const label = (p: Proposal) => `Assistant: ${p.summary}`;
  /** Shows the ticked changes of a proposal in the grid, as one undo step (none when nothing is ticked). */
  const show = (before: Layout, p: Proposal, on: boolean[]) => controller.replace(p.ops.filter((_, i) => on[i]).reduce(applyOp, before), label(p), true);

  const settle = (status: Exclude<Status, 'previewing'>) => {
    const p = preview.current;
    if (!p) return;
    // Takes the preview's undo step away, so a discarded proposal leaves nothing behind.
    if (status === 'discarded') controller.replace(p.before, p.label, true);
    patch(p.entry, (e) => (e.kind === 'assistant' && e.proposal ? { ...e, proposal: { ...e.proposal, status } } : e));
    preview.current = null;
  };

  const send = async (words: string) => {
    const prompt = words.trim();
    if (!prompt || busy) return;
    setText('');
    if (prompt === WHY) {
      const row = explainRow();
      setEntries((list) => [...list, { kind: 'user', text: prompt }, row ? { kind: 'explain', row } : { kind: 'error', text: 'Pick a row in the grid first, then ask again.' }]);
      return;
    }
    if (preview.current) settle('discarded');
    const at = entries.length + 1;
    setEntries((list) => [...list, { kind: 'user', text: prompt }, { kind: 'assistant', text: '', working: 'Reading the grid' }]);
    setBusy(true);
    const controllerAbort = new AbortController();
    abort.current = controllerAbort;
    const onEvent = (e: AssistantEvent) => {
      if (e.type === 'text') patch(at, (x) => (x.kind === 'assistant' ? { ...x, text: x.text + e.text, working: undefined } : x));
      else if (e.type === 'status') patch(at, (x) => (x.kind === 'assistant' ? { ...x, working: e.text } : x));
      else if (e.type === 'error') setEntries((list) => [...list, { kind: 'error', text: e.message }]);
      else if (e.type === 'done') history.current = e.history;
      else if (e.type === 'proposal') {
        // A later proposal in the same answer replaces the earlier one: take that back first.
        if (preview.current) controller.replace(preview.current.before, preview.current.label, true);
        const before = controller.layout;
        const on = e.proposal.ops.map(() => true);
        show(before, e.proposal, on);
        preview.current = { entry: at, before, label: label(e.proposal) };
        patch(at, (x) => (x.kind === 'assistant' ? { ...x, proposal: { ...e.proposal, on, status: 'previewing' } } : x));
      }
    };
    try {
      await ask({ prompt, history: history.current }, onEvent, controllerAbort.signal);
    } catch {
      // Stopped: what came so far stays.
    }
    patch(at, (x) => (x.kind === 'assistant' ? { ...x, working: undefined } : x));
    setBusy(false);
    abort.current = null;
  };

  useEffect(() => {
    if (initial) void send(initial);
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    abort.current?.abort();
    if (preview.current) settle('discarded');
    onClose();
  };

  const toggle = (i: number, k: number) => {
    const e = entries[i];
    if (e?.kind !== 'assistant' || !e.proposal || !preview.current) return;
    const on = e.proposal.on.map((v, j) => (j === k ? !v : v));
    show(preview.current.before, e.proposal, on);
    patch(i, () => ({ ...e, proposal: { ...e.proposal!, on } }));
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(text);
    }
  };

  /** The ticked operations of a proposal that take something away: Apply asks again for those. */
  const removing = (p: Entry & { kind: 'assistant' }) => {
    if (!p.proposal || !preview.current) return [];
    const flags = removals(
      preview.current.before,
      p.proposal.ops.filter((_, k) => p.proposal!.on[k]),
    );
    return p.proposal.operations.filter((_, k) => p.proposal!.on[k]).filter((_, k) => flags[k]);
  };
  const confirmEntry = confirming != null ? entries[confirming] : undefined;
  const removed = confirmEntry?.kind === 'assistant' ? removing(confirmEntry) : [];

  return (
    <StudioShell label="Assistant" description={`Ask for changes to ${title} in words`} onClose={close}>
      <EditorHeader>
        <Sparkles className="ml-1 size-3.5 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 px-1">
          <div className="text-xs font-medium">Assistant</div>
          <div className="truncate text-[11px] text-muted-foreground">{[title, layoutName].filter(Boolean).join(', ')}</div>
        </div>
      </EditorHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs" role="log" aria-live="polite" aria-label="Conversation">
        {!entries.length && (
          <p className="m-0 text-muted-foreground">Ask for a change in words: formats, rules, calculated columns, alerts, filters. Changes preview in the grid before you keep them.</p>
        )}
        {entries.map((e, i) => {
          if (e.kind === 'user')
            return (
              <p key={i} className="m-0 self-end rounded-sm bg-muted px-2.5 py-1.5 whitespace-pre-wrap">
                {e.text}
              </p>
            );
          if (e.kind === 'error')
            return (
              <p key={i} role="alert" className="m-0 text-destructive">
                {e.text}
              </p>
            );
          if (e.kind === 'explain') return <RowAnswer key={i} row={e.row} />;
          const p = e.proposal;
          const ticked = p ? p.on.filter(Boolean).length : 0;
          return (
            <div key={i} className="flex flex-col gap-2">
              {e.text && <p className="m-0 leading-relaxed whitespace-pre-wrap">{e.text}</p>}
              {e.working && <p className="m-0 animate-pulse text-muted-foreground">{e.working}…</p>}
              {p && (
                <section aria-label={p.summary} className="rounded-sm border border-border bg-background">
                  <header className="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
                    <Badge className={cn(p.status === 'previewing' && 'bg-primary/15 text-primary')}>
                      {p.status === 'previewing' ? `${ticked} of ${p.ops.length} previewing` : p.status === 'applied' ? 'Applied' : 'Discarded'}
                    </Badge>
                    <span className="truncate text-muted-foreground">{p.summary}</span>
                  </header>
                  <ul className="m-0 flex list-none flex-col gap-1 p-2.5">
                    {p.operations.map((words, k) => {
                      const when = conditionOf(p.ops[k]!);
                      const n = when && p.status === 'previewing' && p.on[k] ? count(when) : null;
                      return (
                        <li key={k} className="flex items-start gap-2">
                          <Checkbox id={`a${i}-${k}`} checked={p.on[k]} disabled={p.status !== 'previewing'} onCheckedChange={() => toggle(i, k)} className="mt-px" />
                          <label htmlFor={`a${i}-${k}`} className={cn('leading-snug', !p.on[k] && 'text-muted-foreground line-through')}>
                            {words}
                            {n && (
                              <span className="text-muted-foreground">
                                {' '}
                                ({n.matches.toLocaleString()} of {n.rows.toLocaleString()} rows now)
                              </span>
                            )}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  {p.status === 'previewing' && (
                    <footer className="flex gap-1.5 border-t border-border px-2.5 py-1.5">
                      <Button size="sm" disabled={!ticked} onClick={() => (removing(e).length ? setConfirming(i) : settle('applied'))}>
                        Apply {ticked} {ticked === 1 ? 'change' : 'changes'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => settle('discarded')}>
                        Discard
                      </Button>
                    </footer>
                  )}
                </section>
              )}
            </div>
          );
        })}
        <div ref={end} />
      </div>

      {!busy && (
        <div className="flex flex-wrap gap-1 px-3 pb-2">
          {[...starters, WHY].map((s) => (
            <Button key={s} size="sm" variant="outline" className="h-6 text-[11px]" onClick={() => void send(s)}>
              {s}
            </Button>
          ))}
        </div>
      )}
      <footer className="shrink-0 border-t border-border bg-card px-3 py-2">
        <div className="flex w-full flex-col gap-1">
          <div className="flex items-end gap-1.5">
            <Textarea
              aria-label="Ask about this grid"
              placeholder="Ask about this grid"
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              className="min-h-0 flex-1 resize-none text-xs"
              data-autofocus
            />
            {busy ? (
              <Button size="icon" variant="outline" aria-label="Stop" onClick={() => abort.current?.abort()}>
                <Square />
              </Button>
            ) : (
              <Button size="icon" aria-label="Send" disabled={!text.trim()} onClick={() => void send(text)}>
                <ArrowUp />
              </Button>
            )}
          </div>
          <p className="m-0 text-[11px] text-muted-foreground">
            Shares the columns, the layout and {sample} sample rows.{heldBack.length ? ` ${heldBack.join(', ')} ${heldBack.length === 1 ? 'is' : 'are'} held back by this app.` : ''}
          </p>
        </div>
      </footer>

      <AlertDialog open={confirming != null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Apply changes that remove things?</AlertDialogTitle>
          <AlertDialogDescription>{removed.join('; ')}. You can still undo, or leave the layout unsaved.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => settle('applied')}>Apply</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </StudioShell>
  );
}

/** "Why is this row red?": the rules that hold for the row, and the values that made them hold. */
function RowAnswer({ row }: { row: RowExplanation }) {
  const on = row.rules.filter((r) => !r.off);
  if (!on.length) return <p className="m-0">No rule styles {row.label}: it looks the way its columns are formatted.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="m-0">
        {row.label} matches {on.length === 1 ? 'one rule' : `${on.length} rules`}, top first:
      </p>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {on.map((r) => (
          <li key={r.id} className="rounded-sm border border-border bg-background px-2.5 py-1.5">
            <div className="font-medium">
              {r.name}{' '}
              <span className="font-normal text-muted-foreground">
                ({r.target === 'row' ? 'the whole row' : r.target === 'cells' ? `cells: ${r.columns?.join(', ') ?? 'all'}` : r.target === 'exclude' ? 'left out' : r.target})
              </span>
            </div>
            <code className="block font-mono text-[11px] text-muted-foreground">{r.when}</code>
            <div className="text-[11px]">{r.values.map(([name, v]) => `${name} ${v == null ? 'empty' : typeof v === 'number' ? v.toLocaleString() : String(v)}`).join(', ')}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
