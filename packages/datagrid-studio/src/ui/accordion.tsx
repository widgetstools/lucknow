import { ChevronRight } from 'lucide-react';
import { Accordion as AccordionPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '../lib/utils';

// shadcn/ui Accordion, used for the inspector's collapsible sections.
export const Accordion = (props: ComponentProps<typeof AccordionPrimitive.Root>) => <AccordionPrimitive.Root data-slot="accordion" {...props} />;

export const AccordionItem = ({ className, ...props }: ComponentProps<typeof AccordionPrimitive.Item>) => (
  <AccordionPrimitive.Item data-slot="accordion-item" className={cn('border-b border-border', className)} {...props} />
);

export function AccordionTrigger({ className, children, ...props }: ComponentProps<typeof AccordionPrimitive.Trigger>) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          'flex h-8 flex-1 items-center gap-1.5 px-3 text-left text-xs font-medium outline-none hover:bg-accent/50 focus-visible:bg-accent/50 [&[data-state=open]>svg]:rotate-90',
          className,
        )}
        {...props}
      >
        <ChevronRight className="size-3 text-muted-foreground transition-transform" aria-hidden />
        {children}
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

export const AccordionContent = ({ className, children, ...props }: ComponentProps<typeof AccordionPrimitive.Content>) => (
  <AccordionPrimitive.Content data-slot="accordion-content" className="overflow-hidden" {...props}>
    <div className={cn('flex flex-col gap-1 px-3 pb-3', className)}>{children}</div>
  </AccordionPrimitive.Content>
);
