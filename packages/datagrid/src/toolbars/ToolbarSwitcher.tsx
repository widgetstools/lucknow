import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { Icons } from '../icons';
import type { ToolbarId } from '../types';
import { cx } from './Toolbar';

const ITEMS: { id: ToolbarId; label: string; icon: () => ReactNode }[] = [
  { id: 'main', label: 'Main', icon: Icons.layout },
  { id: 'format', label: 'Format', icon: Icons.brush },
  { id: 'quickFilter', label: 'Filter', icon: Icons.search },
  { id: 'edit', label: 'Edit', icon: Icons.pencil },
  { id: 'custom', label: 'Custom', icon: Icons.sliders },
];

export interface ToolbarSwitcherProps {
  /** Current visibility of every toolbar. */
  visibility: Record<ToolbarId, boolean>;
  /** Toolbars that can be shown here; the custom one only exists when the grid has children. */
  available: ToolbarId[];
  /** Label of the custom toolbar, used for its switch. */
  customLabel?: string;
  onChange: (id: ToolbarId, visible: boolean) => void;
}

/**
 * A small pill on the grid's top edge. Clicking it opens a thin floating bubble with a switch per
 * toolbar. Closes on Escape, on a click outside, or by clicking the pill again.
 */
export function ToolbarSwitcher({ visibility, available, customLabel, onChange }: ToolbarSwitcherProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const bubbleId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        handle.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    // Move focus into the bubble so keyboard users land on the first switch.
    root.current?.querySelector<HTMLButtonElement>('[role="switch"]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const items = ITEMS.filter((item) => available.includes(item.id));
  const shown = items.filter((item) => visibility[item.id]).length;

  return (
    <div ref={root} className={cx('wt-dg-switcher', open && 'is-open')}>
      <button
        ref={handle}
        type="button"
        className="wt-dg-handle"
        aria-label="Show or hide toolbars"
        title={`Toolbars (${shown}/${items.length} shown)`}
        aria-expanded={open}
        aria-controls={bubbleId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="wt-dg-handle-bar" />
      </button>
      {open && (
        <div id={bubbleId} className="wt-dg-bubble" role="group" aria-label="Toolbars">
          {items.map(({ id, label, icon: Icon }) => {
            const on = visibility[id];
            const name = id === 'custom' && customLabel ? customLabel : label;
            return (
              <button
                key={id}
                type="button"
                role="switch"
                aria-checked={on}
                className={cx('wt-dg-chip', on && 'is-on')}
                title={`${on ? 'Hide' : 'Show'} the ${name} toolbar`}
                onClick={() => onChange(id, !on)}
              >
                <Icon />
                <span>{name}</span>
                <span className="wt-dg-switch" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
