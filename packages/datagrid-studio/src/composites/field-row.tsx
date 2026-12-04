import { RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '../lib/utils';
import { Tooltip } from '../ui/tooltip';

/**
 * One property row: a muted label, the control, and, once the value differs from the column's
 * default, a brighter label and a reset button.
 */
export function FieldRow({
  label,
  htmlFor,
  changed,
  onReset,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  changed?: boolean;
  onReset?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('group/row grid min-h-8 grid-cols-[84px_1fr_20px] items-center gap-2 py-0.5', className)} data-changed={changed || undefined}>
      <label htmlFor={htmlFor} className={cn('truncate text-xs', changed ? 'text-foreground' : 'text-muted-foreground')}>
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-1.5">{children}</div>
      {changed && onReset ? (
        <Tooltip content={`Reset ${label.toLowerCase()}`}>
          <button
            type="button"
            aria-label={`Reset ${label.toLowerCase()}`}
            onClick={onReset}
            className="grid size-5 place-items-center rounded-[var(--radius)] text-muted-foreground/70 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <RotateCcw className="size-3" />
          </button>
        </Tooltip>
      ) : (
        <span />
      )}
    </div>
  );
}

/** A titled group of rows. The title says what part of the column it changes. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-border px-4 pb-3 pt-2.5 first:border-t-0" aria-label={title}>
      <div className="flex h-6 items-center justify-between">
        <h3 className="text-xs font-medium text-foreground">{title}</h3>
        {aside}
      </div>
      <div className="mt-1 flex flex-col">{children}</div>
    </section>
  );
}
