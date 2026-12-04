import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '../lib/utils';

// shadcn/ui ToggleGroup, as a joined segmented control.
export const ToggleGroup = ({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Root>) => (
  <ToggleGroupPrimitive.Root
    data-slot="toggle-group"
    className={cn('inline-flex h-7 items-stretch gap-px rounded-[var(--radius)] border border-input bg-muted p-0.5', className)}
    {...props}
  />
);

export const ToggleGroupItem = ({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Item>) => (
  <ToggleGroupPrimitive.Item
    data-slot="toggle-group-item"
    className={cn(
      'inline-flex min-w-6 items-center justify-center gap-1 rounded-[calc(var(--radius)-1px)] px-1.5 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40 data-[state=on]:bg-background dark:data-[state=on]:bg-secondary data-[state=on]:text-foreground data-[state=on]:shadow-sm [&_svg]:size-3.5',
      className,
    )}
    {...props}
  />
);
