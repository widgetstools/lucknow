import { FILL_COLORS, TEXT_COLORS, THEME_COLORS, type LayoutController, type ThemeColor } from '@widgetstools/grid-config';
import { RotateCcw } from 'lucide-react';

import { ColorField } from './composites/color-field';
import { FieldRow, Section } from './composites/field-row';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip } from './ui/tooltip';

const NORMAL = 'normal';
/** Solid colors, then their tints (named apart, since both come from the same tokens). */
const SWATCHES = [...TEXT_COLORS, ...FILL_COLORS.map((s) => ({ ...s, label: `${s.label} tint` }))].filter((s) => s.value);

const NAMES: Record<ThemeColor, string> = {
  tickUp: 'Tick up',
  tickDown: 'Tick down',
  flash: 'Change flash',
  rowHover: 'Row hover',
  selection: 'Selected rows',
  rangeFill: 'Range fill',
  rangeBorder: 'Range border',
  zebra: 'Alternate rows',
  pinnedRow: 'Pinned rows',
  header: 'Header',
  gridLines: 'Grid lines',
  columnHover: 'Column hover',
};

/** The grid's density and colors for this layout. Each color has a light and a dark value; unset ones keep the theme's. */
export function Appearance({ controller }: { controller: LayoutController }) {
  const theme = controller.layout.theme;
  const update = (patch: Record<string, unknown>) => controller.apply({ op: 'theme.update', patch } as never);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Section title="Density">
        <FieldRow label="Rows" changed={!!theme?.density} onReset={() => update({ density: null })}>
          <ToggleGroup type="single" aria-label="Density" value={theme?.density ?? NORMAL} onValueChange={(v) => v && update({ density: v === NORMAL ? null : v })}>
            <ToggleGroupItem value="compact">Compact</ToggleGroupItem>
            <ToggleGroupItem value={NORMAL}>Normal</ToggleGroupItem>
            <ToggleGroupItem value="comfortable">Comfortable</ToggleGroupItem>
          </ToggleGroup>
        </FieldRow>
        <p className="m-0 pb-1 text-xs text-muted-foreground">Row height, header height and font size change together.</p>
      </Section>
      <Section title="Colors">
        <div className="grid grid-cols-[96px_1fr_1fr_20px] items-center gap-x-2 gap-y-1 pb-1 text-[11px] text-muted-foreground">
          <span />
          <span>Light</span>
          <span>Dark</span>
          <span />
        </div>
        <ul aria-label="Grid colors" className="m-0 flex list-none flex-col gap-1 p-0">
          {THEME_COLORS.map((name) => {
            const pair = theme?.colors?.[name];
            return (
              <li key={name} className="grid grid-cols-[96px_1fr_1fr_20px] items-center gap-2" data-changed={pair ? true : undefined}>
                <span className={pair ? 'truncate text-xs text-foreground' : 'truncate text-xs text-muted-foreground'}>{NAMES[name]}</span>
                {(['light', 'dark'] as const).map((scheme) => (
                  <ColorField
                    key={scheme}
                    label={`${NAMES[name]}, ${scheme}`}
                    value={pair?.[scheme]}
                    swatches={SWATCHES}
                    onChange={(c) => update({ colors: { [name]: c ? { [scheme]: c } : { ...pair, [scheme]: undefined } } })}
                  />
                ))}
                {pair ? (
                  <Tooltip content={`Reset ${NAMES[name].toLowerCase()}`}>
                    <button
                      type="button"
                      aria-label={`Reset ${NAMES[name].toLowerCase()}`}
                      onClick={() => update({ colors: { [name]: null } })}
                      className="grid size-5 place-items-center rounded-[var(--radius)] text-muted-foreground/70 hover:bg-muted hover:text-foreground"
                    >
                      <RotateCcw className="size-3" />
                    </button>
                  </Tooltip>
                ) : (
                  <span />
                )}
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}
