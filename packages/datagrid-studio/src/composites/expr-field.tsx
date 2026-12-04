import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { StudioExpressions } from '../types';
import { Button } from '../ui/button';
import { ConditionBuilder } from './condition-builder';
import { ExpressionEditor, ExprStatus, type ExprCheck } from './expression-editor';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * An expression that changes the layout only when applied (Apply, or ⌘Enter), once it checks: the
 * editor, the line under it with the result type (and `describe`'s live facts), Revert and Apply.
 */
export function ExprField({
  label,
  value,
  onApply,
  expressions,
  placeholder,
  describe,
  refuse,
  builder,
}: {
  label: string;
  value: string;
  onApply: (src: string) => void;
  expressions: StudioExpressions;
  placeholder?: string;
  /** Live facts for the status line, from a draft that checks: "matches 214 of 2,000 rows". */
  describe?: (src: string) => ReactNode;
  /** A reason this kind of expression can't be used, such as a book alert reading a row. */
  refuse?: (r: ExprCheck & { ok: true }) => string | null;
  /** Offer the condition builder: pick column, test and value instead of typing. */
  builder?: boolean;
}) {
  const [building, setBuilding] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const result = useMemo((): ExprCheck | undefined => {
    if (!draft.trim()) return undefined;
    const r = expressions.check(draft);
    const why = r.ok && refuse?.(r);
    return why ? { ok: false, issues: [{ from: 0, to: draft.length, message: why }] } : r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressions, draft]);
  const changed = draft !== value;
  const canApply = changed && !!result?.ok;
  const apply = () => canApply && onApply(draft.trim());

  return (
    <div className="flex flex-col gap-2">
      {builder && (
        <div className="flex items-center gap-2">
          <Button variant={building ? 'secondary' : 'ghost'} size="sm" aria-pressed={building} onClick={() => setBuilding((b) => !b)}>
            {building ? 'Hide builder' : 'Build without typing'}
          </Button>
          {building && <span className="text-xs text-muted-foreground">Writes the expression below; Apply when it matches what you want.</span>}
        </div>
      )}
      {builder && building && <ConditionBuilder columns={expressions.columns()} onChange={setDraft} />}
      <ExpressionEditor label={label} value={draft} onChange={setDraft} onSubmit={apply} check={(src) => expressions.check(src)} columns={() => expressions.columns()} placeholder={placeholder} />
      <div className="flex min-h-6 items-center gap-2">
        <div className="min-w-0 flex-1">
          <ExprStatus result={result}>{result?.ok && describe?.(draft)}</ExprStatus>
        </div>
        {changed && (
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(value)}>
              Revert
            </Button>
            <Button size="sm" disabled={!canApply} onClick={apply} title={`Apply (${MAC ? '⌘' : 'Ctrl+'}Enter)`}>
              Apply
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
