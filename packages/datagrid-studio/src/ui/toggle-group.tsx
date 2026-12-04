import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '../lib/utils';

// shadcn/ui ToggleGroup, as a joined segmented control.
export const ToggleGroup = ({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Root>) => (
  <ToggleGroupPrimitive.Root
    data-slot="toggle-group"
    className={cn('inline-flex h-7 items-stretch overflow-hidden rounded-[var(--radius)] border border-input', className)}
    {...props}
  />
);

export const ToggleGroupItem = ({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Item>) => (
  <ToggleGroupPrimitive.Item
    data-slot="toggle-group-item"
    className={cn(
      'inline-flex min-w-7 items-center justify-center gap-1 px-1.5 text-xs text-muted-foreground outline-none transition-colors [&:not(:first-child)]:border-l [&:not(:first-child)]:border-input hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-foreground [&_svg]:size-3.5',
      className,
    )}
    {...props}
  />
);
