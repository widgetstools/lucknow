import { Minus, Plus } from 'lucide-react';

import { Button } from '../ui/button';

/** A small whole-number stepper: −, the value, +. With no value yet, − gives `min` and + gives `min + 1`. */
export function Stepper({ label, value, placeholder, min, max, onChange }: { label: string; value: number | undefined; placeholder: string; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="inline-flex h-7 items-stretch overflow-hidden rounded-[var(--radius)] border border-input" role="group" aria-label={label}>
      <Button variant="ghost" size="icon" className="rounded-none" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value != null && value <= min} onClick={() => onChange(value == null ? min : value - 1)}>
        <Minus />
      </Button>
      <output className="grid w-8 place-items-center border-x border-input font-mono text-xs" aria-live="polite">
        {value ?? <span className="text-muted-foreground">{placeholder}</span>}
      </output>
      <Button variant="ghost" size="icon" className="rounded-none" aria-label={`More ${label.toLowerCase()}`} disabled={value != null && value >= max} onClick={() => onChange(value == null ? min + 1 : value + 1)}>
        <Plus />
      </Button>
    </div>
  );
}
