// Shared presets for format editors: the toolbar and the column inspector.
import type { CellBorder, ColumnFormat, NumberStyle } from './format';

export interface Swatch {
  label: string;
  /** CSS color; `undefined` removes the color. */
  value: string | undefined;
}

/**
 * Text colors from the design system's tokens (with fallbacks), so they follow light and dark mode
 * and any shadcn theme.
 */
export const TEXT_COLORS: Swatch[] = [
  { label: 'Default', value: undefined },
  { label: 'Muted', value: 'var(--muted-foreground, #68707a)' },
  { label: 'Accent', value: 'var(--primary-text, #8a4f2a)' },
  { label: 'Positive', value: 'var(--positive, #16a34a)' },
  { label: 'Negative', value: 'var(--negative, #dc2626)' },
  { label: 'Warning', value: 'var(--warning, #d4a017)' },
  { label: 'Info', value: 'var(--info, #2563eb)' },
  { label: 'Violet', value: 'var(--chart-4, #7c3aed)' },
];

const tint = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, transparent)`;

/** Fill colors: soft tints that keep the text readable in both modes. */
export const FILL_COLORS: Swatch[] = [
  { label: 'None', value: undefined },
  { label: 'Neutral', value: tint('var(--foreground, #181d1f)', 8) },
  { label: 'Accent', value: tint('var(--primary, #f3b88f)', 22) },
  { label: 'Positive', value: tint('var(--positive, #16a34a)', 16) },
  { label: 'Negative', value: tint('var(--negative, #dc2626)', 16) },
  { label: 'Warning', value: tint('var(--warning, #d4a017)', 20) },
  { label: 'Info', value: tint('var(--info, #2563eb)', 16) },
  { label: 'Violet', value: tint('var(--chart-4, #7c3aed)', 16) },
];

export const BORDERS: { value: CellBorder | undefined; label: string }[] = [
  { value: undefined, label: 'No border' },
  { value: 'all', label: 'All sides' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
];

export const FONT_SIZES = [9, 10, 11, 12, 13, 14, 16, 18, 20];

export const NUMBER_STYLES: { value: NumberStyle | undefined; label: string; short: string; example: string }[] = [
  { value: undefined, label: 'General', short: 'GENERAL', example: '1234.5' },
  { value: 'number', label: 'Number', short: 'NUMBER', example: '1,234.50' },
  { value: 'currency', label: 'Currency', short: 'USD', example: '$1,234.50' },
  { value: 'percent', label: 'Percent', short: 'PCT', example: '12.35%' },
  { value: 'bps', label: 'Basis points', short: 'BPS', example: '125 bp' },
  { value: 'scientific', label: 'Scientific', short: 'SCI', example: '1.23E3' },
  { value: 'accounting', label: 'Accounting', short: 'ACCT', example: '($1,234.50)' },
  { value: 'tick32', label: 'Bond 32nds', short: 'TICK32', example: '99-16+' },
  { value: 'tick128', label: 'Bond 32nds and quarters', short: 'TICK128', example: '99-162' },
  { value: 'tick256', label: 'Bond 32nds and eighths', short: 'TICK256', example: '99-163' },
  { value: 'duration', label: 'Duration (seconds)', short: 'DUR', example: '1:02:03' },
];

/** Currencies offered first; any ISO 4217 code can be typed. */
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'HKD', 'SGD', 'CNY', 'INR', 'SEK', 'NOK'];

/** Date and time formats, as Excel codes. */
export const DATE_FORMATS: { group: 'Date' | 'Date and time' | 'Time'; label: string; code: string }[] = [
  { group: 'Date', label: 'ISO', code: 'yyyy-mm-dd' },
  { group: 'Date', label: 'Day-Mon-Year', code: 'dd-mmm-yyyy' },
  { group: 'Date', label: 'Day-Mon-YY', code: 'dd-mmm-yy' },
  { group: 'Date', label: 'UK', code: 'dd/mm/yyyy' },
  { group: 'Date', label: 'US', code: 'mm/dd/yyyy' },
  { group: 'Date', label: 'Long', code: 'd mmmm yyyy' },
  { group: 'Date', label: 'Weekday', code: 'dddd, d mmmm yyyy' },
  { group: 'Date and time', label: 'ISO', code: 'yyyy-mm-dd hh:mm:ss' },
  { group: 'Date and time', label: 'ISO minutes', code: 'yyyy-mm-dd hh:mm' },
  { group: 'Date and time', label: 'Day-Mon-Year', code: 'dd-mmm-yyyy hh:mm:ss' },
  { group: 'Date and time', label: 'US 12-hour', code: 'mm/dd/yyyy h:mm AM/PM' },
  { group: 'Time', label: 'Seconds', code: 'hh:mm:ss' },
  { group: 'Time', label: 'Milliseconds', code: 'hh:mm:ss.000' },
  { group: 'Time', label: 'Minutes', code: 'hh:mm' },
  { group: 'Time', label: '12-hour', code: 'h:mm AM/PM' },
];

export interface FormatTemplate {
  id: string;
  label: string;
  description: string;
  format: ColumnFormat;
}

/** Ready-made column formats for trading screens. Applying one replaces the column's format. */
export const TEMPLATES: FormatTemplate[] = [
  { id: 'price', label: 'Price', description: 'Right, 2 decimals, separators', format: { align: 'right', numberStyle: 'number', decimals: 2, thousands: true } },
  { id: 'quantity', label: 'Quantity', description: 'Right, whole numbers, separators', format: { align: 'right', numberStyle: 'number', decimals: 0, thousands: true } },
  { id: 'notional', label: 'Notional', description: 'Right, US dollars, no cents', format: { align: 'right', numberStyle: 'currency', decimals: 0 } },
  { id: 'pnl', label: 'P&L', description: 'Right, 2 decimals, green / red by sign', format: { align: 'right', numberStyle: 'number', decimals: 2, thousands: true, signColors: true } },
  { id: 'change', label: 'Change %', description: 'Right, percent, green / red by sign', format: { align: 'right', numberStyle: 'percent', decimals: 2, signColors: true } },
  { id: 'spread', label: 'Spread', description: 'Right, basis points', format: { align: 'right', numberStyle: 'bps', decimals: 1 } },
  { id: 'bond', label: 'Bond price', description: 'Right, 32nds', format: { align: 'right', numberStyle: 'tick32' } },
  { id: 'highlight', label: 'Highlight', description: 'Bold, accent text and fill', format: { bold: true, color: TEXT_COLORS[2].value, background: FILL_COLORS[2].value } },
  { id: 'subtle', label: 'Subtle', description: 'Muted text', format: { color: TEXT_COLORS[1].value } },
];
