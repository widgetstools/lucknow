import type { Column, GridApi } from 'ag-grid-community';
import type { ColumnFormat } from '@widgetstools/grid-config';

export { BORDERS, DATE_FORMATS, FILL_COLORS, FONT_SIZES, NUMBER_STYLES, TEMPLATES, TEXT_COLORS } from '@widgetstools/grid-config';
export type { FormatTemplate, Swatch } from '@widgetstools/grid-config';

const SAMPLE_ROWS = 200;

/**
 * A sensible format for a column, judged from its first rows: numbers go right-aligned with as many
 * decimals as the data uses (up to 4) and separators for large values; text goes left-aligned.
 */
export function autoFormat(api: GridApi, column: Column): ColumnFormat {
  const count = Math.min(api.getDisplayedRowCount(), SAMPLE_ROWS);
  let numbers = 0;
  let others = 0;
  let decimals = 0;
  let max = 0;
  let negatives = false;
  for (let i = 0; i < count; i++) {
    const node = api.getDisplayedRowAtIndex(i);
    if (!node || node.group) continue;
    const value = api.getCellValue({ rowNode: node, colKey: column });
    if (value == null || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      numbers++;
      max = Math.max(max, Math.abs(value));
      negatives ||= value < 0;
      const text = String(value);
      const dot = text.indexOf('.');
      if (dot >= 0 && !text.includes('e')) decimals = Math.max(decimals, text.length - dot - 1);
    } else {
      others++;
    }
  }
  if (numbers > 0 && others === 0) {
    return {
      align: 'right',
      numberStyle: 'number',
      decimals: Math.min(decimals, 4),
      thousands: max >= 10_000,
      signColors: negatives || undefined,
    };
  }
  return { align: 'left' };
}
