import type { ReactNode } from 'react';

import { cn } from '../lib/utils';
import { Tooltip } from '../ui/tooltip';

/**
 * One labelled row of an inspector section. A non-default value shows an apricot dot, which is
 * also the row's reset button.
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
    <div className={cn('grid min-h-7 grid-cols-[68px_1fr_14px] items-center gap-2', className)} data-changed={changed || undefined}>
      <label htmlFor={htmlFor} className="truncate text-xs text-muted-foreground">
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-1.5">{children}</div>
      {changed && onReset ? (
        <Tooltip content={`Reset ${label.toLowerCase()}`}>
          <button
            type="button"
            aria-label={`Reset ${label.toLowerCase()}`}
            onClick={onReset}
            className="group grid size-3.5 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span className="size-1.5 rounded-full bg-primary transition-transform group-hover:scale-150" />
          </button>
        </Tooltip>
      ) : (
        <span />
      )}
    </div>
  );
}
