import type { KeyboardEvent, ReactNode } from 'react';

import { cn } from '../lib/utils';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';

/**
 * The studio's frame: a sheet over the right edge of the grid with a docked editor, and, when
 * `list` is given, a list pane beside it (every column, later every rule or alert). Escape in a
 * text field or expression puts the text back (or closes completions) rather than closing; the
 * next Escape closes.
 */
export function StudioShell({
  label,
  description,
  list,
  onClose,
  onKeyDown,
  children,
}: {
  label: string;
  description: string;
  list?: ReactNode;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  children: ReactNode;
}) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        aria-label={label}
        className={cn(list && 'w-[744px]')}
        onKeyDown={onKeyDown}
        onOpenAutoFocus={(e) => {
          // Land on the editor's active tab rather than the first button.
          e.preventDefault();
          const root = e.currentTarget as HTMLElement | null;
          requestAnimationFrame(() => root?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus());
        }}
        onEscapeKeyDown={(e) => {
          const target = e.target as HTMLElement;
          if (target.matches('input, textarea')) e.preventDefault();
          // In the expression editor, Escape closes its completions, then leaves it; the next one closes.
          if (target.closest('.cm-editor')) {
            e.preventDefault();
            if (!target.closest('.cm-editor')!.querySelector('.cm-tooltip-autocomplete')) target.blur();
          }
        }}
      >
        <SheetTitle>{label}</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
        <div className="flex min-h-0 flex-1">
          {list && <div className="flex w-[360px] shrink-0 flex-col border-r border-border">{list}</div>}
          <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The editor's header and footer bars, the same in every editor. */
export const EditorHeader = ({ children }: { children: ReactNode }) => <header className="flex h-11 shrink-0 items-center gap-1 border-b border-border bg-card px-2">{children}</header>;
export const EditorFooter = ({ children }: { children: ReactNode }) => <footer className="flex h-11 shrink-0 items-center gap-2 border-t border-border bg-card px-3">{children}</footer>;
