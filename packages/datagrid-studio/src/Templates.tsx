import { resolveFormat, TEMPLATES, templateIdFor, type LayoutController } from '@widgetstools/grid-config';
import { Trash2, X } from 'lucide-react';

import { CommitInput } from './composites/commit-input';
import { Section } from './composites/field-row';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Tooltip } from './ui/tooltip';

const ICON = 'grid size-5 place-items-center rounded-[var(--radius)] text-muted-foreground/70 hover:bg-muted hover:text-foreground';

/**
 * The templates under a column's own format, in order (a later one wins where two set the same
 * thing): add one, take one off, save what the column shows as a new one, or delete a saved one.
 */
export function TemplatesSection({ controller, ids, colId }: { controller: LayoutController; ids: string[]; colId: string }) {
  const layout = controller.layout;
  const applied = layout.columns[colId]?.templates ?? [];
  const saved = Object.entries(layout.templates ?? {}).map(([id, t]) => ({ id, name: t.name, hint: undefined as string | undefined }));
  const all = [...TEMPLATES.map((t) => ({ id: t.id, name: t.label, hint: t.description })), ...saved];
  const nameOf = (id: string) => all.find((t) => t.id === id)?.name ?? id;
  const free = all.filter((t) => !applied.includes(t.id));

  return (
    <Section title="Templates">
      {applied.length > 0 && (
        <ol aria-label="Templates on this column" className="m-0 flex list-none flex-col gap-1 p-0 pb-1">
          {applied.map((id) => (
            <li key={id} className="flex h-7 items-center gap-2 rounded-[var(--radius)] border px-2 text-xs">
              <span className="flex-1 truncate">{nameOf(id)}</span>
              {layout.templates?.[id] && (
                <Tooltip content={`Delete “${nameOf(id)}” from every column`}>
                  <button type="button" aria-label={`Delete template ${nameOf(id)}`} className={ICON} onClick={() => controller.apply({ op: 'template.remove', id })}>
                    <Trash2 className="size-3" />
                  </button>
                </Tooltip>
              )}
              <Tooltip content="Take off this column">
                <button type="button" aria-label={`Remove ${nameOf(id)}`} className={ICON} onClick={() => controller.apply({ op: 'format.removeTemplate', columns: ids, template: id })}>
                  <X className="size-3" />
                </button>
              </Tooltip>
            </li>
          ))}
        </ol>
      )}
      <div className="grid grid-cols-2 gap-2 pb-1">
        <Select value="" onValueChange={(template) => controller.apply({ op: 'format.addTemplate', columns: ids, template })}>
          <SelectTrigger aria-label="Add template" disabled={!free.length}>
            <SelectValue placeholder="Add template" />
          </SelectTrigger>
          <SelectContent>
            {free.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.name}
                {t.hint && <span className="ml-auto pl-3 text-muted-foreground">{t.hint}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CommitInput
          key={Object.keys(layout.templates ?? {}).length}
          aria-label="Save as template"
          placeholder="Save this look as…"
          value=""
          maxLength={100}
          onCommit={(v) => {
            const name = v.trim();
            if (name) controller.apply({ op: 'template.save', id: templateIdFor(layout, name), name, format: resolveFormat(layout, colId) ?? {} });
          }}
        />
      </div>
      <p className="m-0 pb-1 text-xs text-muted-foreground">Later ones win; the column’s own settings win over all.</p>
    </Section>
  );
}
