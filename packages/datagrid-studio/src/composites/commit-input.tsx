import { useEffect, useState, type ComponentProps } from 'react';

import { Input } from '../ui/input';

/**
 * A text input that changes the layout when you press Enter or leave it, not on every keystroke,
 * so one edit is one undo step. Escape puts the saved text back, or leaves the field.
 */
export function CommitInput({ value, onCommit, ...props }: { value: string; onCommit: (v: string) => void } & Omit<ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onCommit(draft);
  return (
    <Input
      {...props}
      data-commit
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          // First Escape puts the text back; with nothing to put back it leaves the field.
          if (draft !== value) setDraft(value);
          else e.currentTarget.blur();
        }
      }}
    />
  );
}
