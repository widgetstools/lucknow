import type { Alert, AlertSeverity, LayoutController } from '@widgetstools/grid-config';
import { ArrowLeft, BellRing, Plus, Trash2, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import { CommitInput } from './composites/commit-input';
import { ExprField } from './composites/expr-field';
import { FieldRow, Section } from './composites/field-row';
import { Stepper } from './composites/stepper';
import { EditorFooter, EditorHeader } from './composites/studio-shell';
import { cn } from './lib/utils';
import { Matches, nextId, useTick } from './RulesPanel';
import type { AlertNotice, StudioAlerts, StudioExpressions } from './types';
import { Button } from './ui/button';
import { Switch } from './ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip } from './ui/tooltip';

const SCOPES: Record<Alert['scope'], string> = { row: 'Each row', book: 'Whole book' };
const SEVERITIES: Record<AlertSeverity, string> = { info: 'Info', warning: 'Warning', critical: 'Critical' };
const DOT: Record<AlertSeverity, string> = { info: 'bg-muted-foreground', warning: 'bg-warning', critical: 'bg-destructive' };
const QUIET_S = 30;

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

type AlertPatch = { name?: string; scope?: Alert['scope']; when?: string; severity?: AlertSeverity; message?: string; flash?: boolean; quietMs?: number | null };
const updateOp = (id: string, patch: AlertPatch) => ({ op: 'alert.update' as const, id, patch });

/** The alerts, each with its switch, and the log of what fired. */
export function AlertList({ controller, alerts, selected, onSelect }: { controller: LayoutController; alerts: StudioAlerts; selected: string | null; onSelect: (id: string) => void }) {
  const list = controller.layout.alerts ?? [];
  const log = useSyncExternalStore(alerts.center.subscribe.bind(alerts.center), () => alerts.center.log);
  const add = () => {
    const id = nextId('alert', (x) => list.some((a) => a.id === x));
    controller.apply({ op: 'alert.add', alert: { id, name: `Alert ${id.slice(6)}`, scope: 'row', when: 'FALSE', severity: 'warning', message: 'Condition met' } });
    onSelect(id);
  };

  return (
    <Tabs defaultValue="alerts" className="flex min-h-0 flex-1 flex-col">
      <EditorHeader>
        <TabsList aria-label="Alerts or log" className="flex-1 justify-start">
          <TabsTrigger value="alerts">Alerts</TabsTrigger>
          <TabsTrigger value="log">Log{log.length ? ` (${log.length})` : ''}</TabsTrigger>
        </TabsList>
        <Button variant="outline" size="sm" onClick={add}>
          <Plus /> New alert
        </Button>
      </EditorHeader>

      <TabsContent value="alerts" className="flex min-h-0 flex-1 flex-col">
        {list.length ? (
          <ul aria-label="Alerts" className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-2">
            {list.map((a) => (
              <li
                key={a.id}
                tabIndex={0}
                aria-label={`${a.name}, ${SCOPES[a.scope]}, ${SEVERITIES[a.severity]}, ${a.off ? 'off' : 'on'}`}
                aria-current={a.id === selected || undefined}
                onKeyDown={(e) => e.key === 'Enter' && onSelect(a.id)}
                onClick={() => onSelect(a.id)}
                className={cn(
                  'grid h-8 cursor-default grid-cols-[28px_8px_minmax(0,1fr)_80px] items-center gap-2 rounded-[var(--radius)] px-1.5 text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50',
                  a.id === selected && 'bg-muted',
                  a.off && 'text-muted-foreground',
                )}
              >
                <Switch aria-label={`${a.name} on`} checked={!a.off} onClick={(e) => e.stopPropagation()} onCheckedChange={(on) => controller.apply({ op: 'alert.toggle', id: a.id, on })} />
                <span className={cn('size-1.5 rounded-full', DOT[a.severity])} aria-hidden />
                <span className="truncate">{a.name}</span>
                <span className="truncate text-right text-muted-foreground">{SCOPES[a.scope]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
            <p className="m-0">Alerts tell you when something happens: a price jumps, an order is rejected, the book goes over a limit.</p>
            <Button size="sm" onClick={add}>
              <Plus /> New alert
            </Button>
          </div>
        )}
        <div className="flex items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="flex-1">Toasts per 10 seconds, then one summary</span>
          <Stepper label="Toasts" value={controller.layout.alertLimit} placeholder="5" min={1} max={50} onChange={(limit) => controller.apply({ op: 'alert.limit', limit })} />
        </div>
      </TabsContent>

      <TabsContent value="log" className="flex min-h-0 flex-1 flex-col">
        <AlertLog log={log} onClear={() => alerts.center.clear()} />
      </TabsContent>
    </Tabs>
  );
}

function AlertLog({ log, onClear }: { log: readonly AlertNotice[]; onClear: () => void }) {
  if (!log.length)
    return <p className="m-0 flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">Alerts that fire, and warnings from checks on edits, are listed here.</p>;
  return (
    <>
      <ol aria-label="Alert log" className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-2">
        {log.map((n) => (
          <li key={n.id} className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-[var(--radius)] px-1.5 py-1 text-xs">
            <span className={cn('size-1.5 translate-y-[-1px] rounded-full', DOT[n.severity])} aria-label={SEVERITIES[n.severity]} />
            <span className="truncate">{n.message}</span>
            <time className="font-mono tabular-nums text-muted-foreground">{time(n.at)}</time>
            <span />
            <span className="truncate text-[11px] text-muted-foreground">{n.name}</span>
          </li>
        ))}
      </ol>
      <EditorFooter>
        <span className="flex-1 text-xs text-muted-foreground">Latest {log.length} of up to 500</span>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear log
        </Button>
      </EditorFooter>
    </>
  );
}

/** One alert: what it watches, when it fires, what it says, and how loudly. */
export function AlertEditor({
  controller,
  alert,
  expressions,
  alerts,
  onBack,
  onClose,
}: {
  controller: LayoutController;
  alert: Alert;
  expressions: StudioExpressions;
  alerts: StudioAlerts;
  onBack: () => void;
  onClose: () => void;
}) {
  const update = (patch: AlertPatch) => controller.apply(updateOp(alert.id, patch));
  const [tested, setTested] = useState<string | null>(null);
  useTick(1000);
  const book = alert.scope === 'book';
  const test = () =>
    setTested(alerts.test(alert.id) ? null : book ? 'The condition is false now; the toast shows today’s values.' : 'The condition holds for no row now; the toast shows the first row.');
  const status = expressions.status('alert', alert.id);

  return (
    <>
      <EditorHeader>
        <Tooltip content="Back to columns">
          <Button variant="ghost" size="icon" aria-label="Back to columns" onClick={onBack}>
            <ArrowLeft />
          </Button>
        </Tooltip>
        <CommitInput
          aria-label="Alert name"
          value={alert.name}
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
        <Section title="Watch">
          <FieldRow label="Checks">
            <ToggleGroup type="single" aria-label="What the alert checks" value={alert.scope} onValueChange={(v) => v && update({ scope: v as Alert['scope'] })}>
              {(Object.keys(SCOPES) as Alert['scope'][]).map((s) => (
                <ToggleGroupItem key={s} value={s}>
                  {SCOPES[s]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FieldRow>
          <p className="m-0 pt-1 text-[11px] text-muted-foreground">
            {book ? 'Checked after each update, against totals such as SUM([Notional]).' : 'Checked on the rows each update changes; fires for a row when the condition turns true.'}
          </p>
        </Section>

        <Section title="When">
          <ExprField
            label="Condition"
            value={alert.when}
            onApply={(when) => update({ when })}
            expressions={expressions}
            placeholder={book ? 'SUM([Notional]) > 50000000' : 'ABS(PCT_CHANGE([Price])) >= 2%'}
            refuse={(r) => (book && r.expr.columns?.length ? 'A book alert reads totals, not a row: SUM([Notional]) > 50000000' : null)}
            builder={!book}
            describe={(src) => (book ? `${expressions.preview(src, 1)[0]?.value === true ? 'true' : 'false'} now` : <Matches src={src} expressions={expressions} />)}
          />
          {status && !status.ok && <p className="m-0 pt-1 text-xs text-destructive">The saved condition doesn’t run: {status.issues[0]?.message}</p>}
        </Section>

        <Section title="Notify">
          <FieldRow label="Severity">
            <ToggleGroup type="single" aria-label="Severity" value={alert.severity} onValueChange={(v) => v && update({ severity: v as AlertSeverity })}>
              {(Object.keys(SEVERITIES) as AlertSeverity[]).map((s) => (
                <ToggleGroupItem key={s} value={s}>
                  {SEVERITIES[s]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FieldRow>
          <FieldRow label="Message">
            <CommitInput aria-label="Message" maxLength={500} value={alert.message} onCommit={(v) => v.trim() && update({ message: v.trim() })} />
          </FieldRow>
          <p className="m-0 pb-1 text-[11px] text-muted-foreground">
            Braces fill in: <code className="font-mono">{'{Symbol}'}</code>, <code className="font-mono">{'{PCT_CHANGE([Price]):+0.0%}'}</code>
          </p>
          {!book && (
            <FieldRow label="Flash row">
              <Switch aria-label="Flash the row" checked={!!alert.flash} onCheckedChange={(flash) => update({ flash })} />
            </FieldRow>
          )}
          <FieldRow label="Quiet for" changed={alert.quietMs !== undefined} onReset={() => update({ quietMs: null })}>
            <CommitInput
              aria-label="Quiet period in seconds"
              inputMode="numeric"
              className="w-20 font-mono"
              value={String((alert.quietMs ?? QUIET_S * 1000) / 1000)}
              onCommit={(v) => {
                const s = Number(v);
                if (v.trim() && Number.isFinite(s) && s >= 0 && s <= 86_400) update({ quietMs: Math.round(s * 1000) });
              }}
            />
            <span className="text-xs text-muted-foreground">seconds after it fires{book ? '' : ', per row'}</span>
          </FieldRow>
        </Section>
      </div>

      <EditorFooter>
        <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => controller.apply({ op: 'alert.remove', id: alert.id })}>
          <Trash2 /> Delete alert
        </Button>
        <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground" aria-live="polite">
          {tested}
        </span>
        <Button variant="outline" disabled={!status?.ok} onClick={test}>
          <BellRing /> Test now
        </Button>
        <Button onClick={onClose}>Done</Button>
      </EditorFooter>
    </>
  );
}
