import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { Icons } from '../icons';
import { cx } from './Toolbar';

export interface ToolbarMenuProps {
  /** Accessible name of the trigger, and its tooltip unless `title` is given. */
  label: string;
  /** Visible content of the trigger (icon and/or text). */
  trigger: ReactNode;
  title?: string;
  disabled?: boolean;
  /** Show the trigger as active (the menu's value is set). */
  active?: boolean;
  /** Show a caret after the trigger content. Default `true`. */
  caret?: boolean;
  className?: string;
  /** Menu content. `close` hides the menu, e.g. after a choice. */
  children: (close: () => void) => ReactNode;
}

const ITEM_SELECTOR = '[role^="menuitem"]:not(:disabled), [data-menu-focus]:not(:disabled)';

/**
 * A toolbar button that opens a small menu below it. The menu is positioned `fixed`, so a scrolling
 * toolbar or the grid's rounded frame never clips it. Closes on Escape, a click outside, scrolling
 * or resizing; arrow keys move between items.
 */
export function ToolbarMenu({ label, trigger, title, disabled, active, caret = true, className, children }: ToolbarMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = () => setOpen(false);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const width = menu.current?.offsetWidth ?? 0;
    // Keep the menu on screen at the right edge.
    setPos({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const onScroll = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  // Focus goes to the current choice, else the first item, once the menu is placed: it is hidden
  // until then, and a hidden element can't take focus.
  const placed = open && !!pos;
  useEffect(() => {
    if (!placed) return;
    (menu.current?.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]') ?? menu.current?.querySelector<HTMLElement>(ITEM_SELECTOR))?.focus();
  }, [placed]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      button.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    // Left and right move the caret in a text field.
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && (e.target as HTMLElement).tagName === 'INPUT') return;
    const items = [...(menu.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    items[(i + step + items.length) % items.length]?.focus();
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={cx('wt-dg-button', 'has-menu', active && 'is-active', className)}
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
        {caret && (
          <span className="wt-dg-caret" aria-hidden="true">
            <Icons.chevronDown />
          </span>
        )}
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          className="wt-dg-menu"
          style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
          onKeyDown={onMenuKey}
        >
          {children(close)}
        </div>
      )}
    </>
  );
}

export interface MenuItemProps {
  children: ReactNode;
  onSelect: () => void;
  /** For choices: whether this one is the current value. */
  checked?: boolean;
  /** Secondary text on the right. */
  hint?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
}

export function MenuItem({ children, onSelect, checked, hint, disabled, danger }: MenuItemProps) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      className={cx('wt-dg-menu-item', checked && 'is-checked', danger && 'is-danger')}
      disabled={disabled}
      onClick={onSelect}
    >
      <span className="wt-dg-menu-check" aria-hidden="true">
        {checked && <Icons.check />}
      </span>
      <span className="wt-dg-menu-label">{children}</span>
      {hint != null && <span className="wt-dg-menu-hint">{hint}</span>}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="wt-dg-menu-heading">{children}</div>;
}

export function MenuSeparator() {
  return <div className="wt-dg-menu-separator" role="separator" />;
}
