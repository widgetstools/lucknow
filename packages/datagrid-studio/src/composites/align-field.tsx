import type { CellAlign } from '@widgetstools/grid-config';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';

import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';
import { FieldRow } from './field-row';

export function AlignField({ value, onChange }: { value: CellAlign | undefined; onChange: (v: CellAlign | null) => void }) {
  return (
    <FieldRow label="Align" changed={!!value} onReset={() => onChange(null)}>
      <ToggleGroup type="single" aria-label="Alignment" value={value ?? ''} onValueChange={(v) => onChange((v || null) as CellAlign | null)}>
        <ToggleGroupItem value="left" aria-label="Align left">
          <AlignLeft />
        </ToggleGroupItem>
        <ToggleGroupItem value="center" aria-label="Align center">
          <AlignCenter />
        </ToggleGroupItem>
        <ToggleGroupItem value="right" aria-label="Align right">
          <AlignRight />
        </ToggleGroupItem>
      </ToggleGroup>
    </FieldRow>
  );
}
