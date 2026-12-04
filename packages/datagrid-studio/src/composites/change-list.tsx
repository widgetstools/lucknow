import type { LayoutDifference } from '@widgetstools/grid-config';

import { cn } from '../lib/utils';

const KIND = { added: 'bg-positive', changed: 'bg-primary', removed: 'bg-negative' } as const;

/** Differences between two layouts, one line each, marked added, changed or removed. */
export function ChangeList({ changes }: { changes: readonly LayoutDifference[] }) {
  if (!changes.length) return <p className="text-xs text-muted-foreground">No unsaved changes.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {changes.map((c, i) => (
        <li key={i} className="flex items-start gap-2 text-xs">
          <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', KIND[c.kind])} aria-label={c.kind} />
          <span>
            <span className="font-medium">{c.subject}</span>
            {c.detail && <span className="text-muted-foreground"> {c.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
