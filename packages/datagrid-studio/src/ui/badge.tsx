import type { ComponentProps } from 'react';

import { cn } from '../lib/utils';

export function Badge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="badge"
      className={cn('inline-flex h-4 items-center rounded-[var(--radius)] border border-border px-1 font-mono text-[10px] text-muted-foreground', className)}
      {...props}
    />
  );
}
