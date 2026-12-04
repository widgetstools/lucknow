import { GripVertical } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';

import { cn } from '../lib/utils';
import { Checkbox } from '../ui/checkbox';

export interface OrderedItem<T extends string> {
  id: T;
  label: string;
  /** Always shown and can't be switched off. */
  locked?: boolean;
}

/**
 * A reorderable list of parts, each switched on or off. Drag the rows, or move the focused row
 * with Alt+↑ / Alt+↓. `value` is the parts shown, in order; hidden ones sit at their default place.
 */
export function OrderedList<T extends string>({ label, items, value, onChange }: { label: string; items: readonly OrderedItem<T>[]; value: readonly T[]; onChange: (v: T[]) => void }) {
  // Shown parts in their order; hidden ones keep their default place, so switching one on or off
  // doesn't move the rows.
  const order: T[] = [...value];
  items.forEach((item, i) => !value.includes(item.id) && order.splice(Math.min(i, order.length), 0, item.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const [dragging, setDragging] = useState<number | null>(null);
  // Only the grip starts a drag, so clicks on the checkbox and label stay clicks.
  const [armed, setArmed] = useState<number | null>(null);
  const rows = useRef<(HTMLLIElement | null)[]>([]);

  const commit = (next: T[], on: ReadonlySet<T>) => onChange(next.filter((id) => on.has(id)));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    commit(next, new Set(value));
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const to = i + (e.key === 'ArrowUp' ? -1 : 1);
    move(i, to);
    requestAnimationFrame(() => rows.current[to]?.focus());
  };

  return (
    <ul aria-label={label} className="flex flex-col overflow-hidden rounded-[var(--radius)] bg-muted/40">
      {order.map((id, i) => {
        const item = byId.get(id)!;
        const on = value.includes(id);
        return (
          <li
            key={id}
            ref={(el) => void (rows.current[i] = el)}
            tabIndex={0}
            draggable={armed === i}
            aria-label={`${item.label}, ${on ? 'shown' : 'hidden'}, position ${i + 1} of ${order.length}. Alt+arrow keys move it.`}
            onKeyDown={(e) => onKey(e, i)}
            onDragStart={(e) => (setDragging(i), e.dataTransfer.setData('text/plain', String(i)), (e.dataTransfer.effectAllowed = 'move'))}
            onDragEnd={() => (setDragging(null), setArmed(null))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => (e.preventDefault(), move(Number(e.dataTransfer.getData('text/plain')), i), setDragging(null))}
            className={cn(
              'flex h-7 items-center gap-2 px-2 text-xs outline-none [&:not(:first-child)]:border-t [&:not(:first-child)]:border-background focus-visible:bg-accent',
              dragging === i && 'opacity-50',
              !on && 'text-muted-foreground',
            )}
          >
            <GripVertical
              className="size-3 cursor-grab text-muted-foreground"
              aria-hidden
              onPointerDown={() => setArmed(i)}
              onPointerUp={() => setArmed(null)}
            />
            <Checkbox
              aria-label={`Show ${item.label.toLowerCase()}`}
              checked={on}
              disabled={item.locked}
              onCheckedChange={(c) => {
                const next = new Set(value);
                if (c) next.add(id);
                else next.delete(id);
                commit(order, next);
              }}
            />
            <span className="flex-1 truncate">{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
