import type { ColumnLayout } from '@widgetstools/grid-config';

/** Format keys that change how numbers are written. */
const NUMBER_KEYS = ['numberStyle', 'decimals', 'thousands', 'scale', 'negative', 'signColors', 'prefix', 'suffix'];

export interface ColumnChange {
  /** Where it shows: the cells, the header, or the numbers in the cells. */
  area: 'Cells' | 'Header' | 'Numbers' | 'Editing';
  /** The property, as the inspector names it. */
  property: string;
}

const NAMES: Record<string, string> = {
  bold: 'Weight',
  weight: 'Weight',
  italic: 'Italic',
  underline: 'Underline',
  fontSize: 'Font size',
  fontFamily: 'Font',
  textCase: 'Letter case',
  color: 'Text color',
  background: 'Fill',
  align: 'Alignment',
  border: 'Borders',
  borderWidth: 'Borders',
  borderStyle: 'Borders',
  borderColor: 'Borders',
  numberStyle: 'Style',
  decimals: 'Decimals',
  thousands: 'Separators',
  scale: 'Scale',
  negative: 'Negatives',
  signColors: 'Sign colors',
  prefix: 'Prefix',
  suffix: 'Suffix',
  label: 'Label',
  tooltip: 'Tooltip',
  icon: 'Icon',
  parts: 'Parts',
  editable: 'Who can edit',
  editor: 'Editor',
  checks: 'Checks',
};

const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

/**
 * What differs between the saved column and the column now, one entry per property people can set
 * (bold and weight are both "Weight"), so the count matches the rows that show as changed.
 */
export function columnChanges(saved: ColumnLayout | undefined, now: ColumnLayout | undefined): ColumnChange[] {
  const out = new Map<string, ColumnChange>();
  const add = (area: ColumnChange['area'], key: string) => {
    const property = NAMES[key] ?? key;
    out.set(`${area}:${property}`, { area, property });
  };
  const keys = (a?: object, b?: object) => new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  const f0 = saved?.format;
  const f1 = now?.format;
  for (const k of keys(f0, f1)) {
    if (k === 'header') continue;
    if (differs(f0?.[k as keyof typeof f0], f1?.[k as keyof typeof f1])) add(NUMBER_KEYS.includes(k) ? 'Numbers' : 'Cells', k);
  }
  for (const k of keys(f0?.header, f1?.header)) {
    if (differs(f0?.header?.[k as never], f1?.header?.[k as never])) add('Header', k);
  }
  for (const k of keys(saved?.header, now?.header)) {
    if (differs(saved?.header?.[k as never], now?.header?.[k as never])) add('Header', k);
  }
  if (differs(saved?.cells?.parts, now?.cells?.parts)) add('Cells', 'parts');
  for (const k of keys(saved?.editing, now?.editing)) {
    if (differs(saved?.editing?.[k as never], now?.editing?.[k as never])) add('Editing', k);
  }
  return [...out.values()];
}
