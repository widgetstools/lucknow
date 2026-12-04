// shadcn/ui Avatar classes (shadcn's version wraps Radix with the same classes).
import type { ComponentProps } from 'react';

import { cn } from '../../lib-utils';

export function Avatar({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="avatar" className={cn('relative flex size-8 shrink-0 overflow-hidden rounded-full', className)} {...props} />;
}
export function AvatarFallback({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="avatar-fallback" className={cn('bg-muted flex size-full items-center justify-center rounded-full text-xs font-medium', className)} {...props} />;
}
