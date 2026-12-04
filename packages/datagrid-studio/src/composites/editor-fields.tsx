import { FILL_COLORS, type TextFormat, type TextPatch } from '@widgetstools/grid-config';
import { useId } from 'react';

import { AlignField } from './align-field';
import { BorderEditor } from './border-editor';
import { ColorField } from './color-field';
import { CommitInput } from './commit-input';
import { FieldRow, Section } from './field-row';
import { StyleFields } from './style-fields';

const FILL_LABEL = { cell: 'Cell fill', header: 'Header fill', group: 'Group fill' } as const;

/** Text, fill and alignment, and borders: the same rows for cells, headers and group headers. */
export function TextSections({ value, onPatch, what }: { value: TextFormat | undefined; onPatch: (p: TextPatch) => void; what: keyof typeof FILL_LABEL }) {
  return (
    <>
      <Section title="Text">
        <StyleFields value={value} onPatch={onPatch} />
      </Section>
      <Section title="Fill and alignment">
        <FieldRow label="Fill" changed={!!value?.background} onReset={() => onPatch({ background: null })}>
          <ColorField label={FILL_LABEL[what]} value={value?.background} swatches={FILL_COLORS} onChange={(c) => onPatch({ background: c ?? null })} />
        </FieldRow>
        <AlignField value={value?.align} onChange={(align) => onPatch({ align })} />
      </Section>
      <Section title="Borders">
        <BorderEditor value={value} onPatch={onPatch} />
      </Section>
    </>
  );
}

/** A labelled text field that changes the layout on Enter or when you leave it. */
export function TextRow({ label, value, placeholder, onCommit }: { label: string; value: string | undefined; placeholder: string; onCommit: (v: string) => void }) {
  const id = useId();
  return (
    <FieldRow label={label} htmlFor={id} changed={!!value} onReset={() => onCommit('')}>
      <CommitInput id={id} value={value ?? ''} placeholder={placeholder} maxLength={200} onCommit={onCommit} />
    </FieldRow>
  );
}
