import { Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '../lib/utils';

export const TooltipProvider = TooltipPrimitive.Provider;

/** shadcn/ui Tooltip, folded into one component: `<Tooltip content="…">trigger</Tooltip>`. */
export function Tooltip({ content, children, className, ...props }: { content: ReactNode; children: ReactNode } & ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          sideOffset={4}
          className={cn('z-50 rounded-[var(--radius)] bg-foreground px-1.5 py-1 text-[11px] text-background', className)}
          {...props}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
