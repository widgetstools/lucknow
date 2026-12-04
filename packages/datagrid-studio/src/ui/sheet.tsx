import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '../lib/utils';

/**
 * shadcn/ui Sheet (a Radix Dialog), here non-modal and rendered in place: it lies over the right
 * edge of its positioned parent, and the page behind stays usable.
 */
export const Sheet = (props: ComponentProps<typeof DialogPrimitive.Root>) => <DialogPrimitive.Root data-slot="sheet" modal={false} {...props} />;

export function SheetContent({ className, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Content
      data-slot="sheet-content"
      // Clicks outside (on the grid) keep it open: they pick another column instead.
      onInteractOutside={(e) => e.preventDefault()}
      className={cn(
        'absolute inset-y-0 right-0 z-20 flex w-[384px] max-w-full flex-col border-l border-border bg-card text-card-foreground shadow-[-16px_0_32px_-12px_rgb(0_0_0/0.45)] outline-none',
        'motion-safe:animate-[wt-sheet-in_160ms_ease-out]',
        className,
      )}
      {...props}
    />
  );
}

export const SheetTitle = ({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) => (
  <DialogPrimitive.Title data-slot="sheet-title" className={cn('sr-only', className)} {...props} />
);

export const SheetDescription = ({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) => (
  <DialogPrimitive.Description data-slot="sheet-description" className={cn('sr-only', className)} {...props} />
);

export const SheetClose = DialogPrimitive.Close;
