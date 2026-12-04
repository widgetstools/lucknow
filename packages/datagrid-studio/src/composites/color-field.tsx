import type { Swatch } from '@widgetstools/grid-config';
import { useState } from 'react';

import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

/** Accepts what the layout's color rule accepts: names, hex, rgb/hsl/oklch, var() and color-mix(). */
const looksLikeColor = (v: string) => typeof CSS === 'undefined' || !CSS.supports || CSS.supports('color', v) || /^var\(|^color-mix\(/.test(v);

/** A color picker: the design system's token swatches, or any CSS color typed in. */
export function ColorField({ label, value, swatches, onChange }: { label: string; value: string | undefined; swatches: Swatch[]; onChange: (v: string | undefined) => void }) {
  const [draft, setDraft] = useState('');
  const named = swatches.find((s) => s.value === value);
  return (
    <Popover onOpenChange={(open) => open && setDraft(named ? '' : (value ?? ''))}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="w-full justify-start font-normal" aria-label={`${label}: ${named?.label ?? value ?? 'Default'}`}>
          <span className={cn('size-3 shrink-0 rounded-[var(--radius)] border border-border', !value && 'bg-[linear-gradient(135deg,transparent_45%,var(--border)_45%,var(--border)_55%,transparent_55%)]')} style={value ? { background: value } : undefined} />
          <span className="truncate" title={named ? undefined : value}>
            {named?.label ?? (value ? 'Custom' : 'Default')}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-52">
        <div className="grid grid-cols-6 gap-1" role="listbox" aria-label={label}>
          {swatches.map((s) => (
            <button
              key={s.label}
              type="button"
              role="option"
              aria-selected={s.value === value}
              title={s.label}
              aria-label={s.label}
              onClick={() => onChange(s.value)}
              className={cn('size-6 rounded-[var(--radius)] border border-border outline-none focus-visible:ring-2 focus-visible:ring-ring', s.value === value && 'ring-2 ring-primary')}
              style={s.value ? { background: s.value } : undefined}
            />
          ))}
        </div>
        <form
          className="mt-2 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const v = draft.trim();
            if (v && looksLikeColor(v)) onChange(v);
          }}
        >
          <Input aria-label={`Custom ${label.toLowerCase()}`} placeholder="#f3b88f, oklch(…)" value={draft} onChange={(e) => setDraft(e.target.value)} aria-invalid={!!draft.trim() && !looksLikeColor(draft.trim())} />
          <Button type="submit" variant="outline">
            Use
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
