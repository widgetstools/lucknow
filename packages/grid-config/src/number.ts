import { formatCode, isDateCode } from './code';
import { MAX_DECIMALS, type ColumnFormat } from './format';

const numberFormats = new Map<string, Intl.NumberFormat>();

function intl(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  let nf = numberFormats.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat(undefined, options);
    numberFormats.set(key, nf);
  }
  return nf;
}

/** Bond price in 32nds: `99-16` for 99 16/32, `99-16+` for 99 16.5/32. */
export function formatTick32(value: number): string {
  return formatTicks(value, 2);
}

/**
 * Bond price in 32nds and a part of a 32nd: `parts` 2 (halves: `99-16+`), 4 (quarters) or 8
 * (eighths). The third digit counts eighths of a 32nd (`99-162` is 99 16¼/32), and a half is `+`.
 */
export function formatTicks(value: number, parts: 2 | 4 | 8): string {
  const sign = value < 0 ? '-' : '';
  // Round to the nearest part first, so 99.99 becomes 100-00 rather than 99-32.
  const units = Math.round(Math.abs(value) * 32 * parts) * (8 / parts);
  const whole = Math.floor(units / 256);
  const rest = units - whole * 256;
  const eighths = rest % 8;
  return `${sign}${whole}-${String(Math.floor(rest / 8)).padStart(2, '0')}${eighths === 0 ? '' : eighths === 4 ? '+' : eighths}`;
}

/** Seconds as `h:mm:ss`, with `decimals` places of a second: 3723.5 → `1:02:03.5`. */
export function formatDuration(seconds: number, decimals = 0): string {
  const sign = seconds < 0 ? '-' : '';
  const factor = 10 ** decimals;
  const total = Math.round(Math.abs(seconds) * factor) / factor;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total - h * 3600 - m * 60;
  const secs = s.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0');
  return `${sign}${h}:${String(m).padStart(2, '0')}:${secs}`;
}

/** Writes any value the way the format says: a code first, then number formats for numbers; `undefined` when the format doesn't write it. */
export function formatValue(value: unknown, format: ColumnFormat): string | undefined {
  if (format.code) return formatCode(value, format.code).text;
  return typeof value === 'number' ? formatNumber(value, format) : undefined;
}

const SCALE = { K: 1e3, M: 1e6, B: 1e9 } as const;

/** Writes a number the way the column's format says: style, decimals, scale, sign and affixes. */
export function formatNumber(value: number, format: ColumnFormat): string {
  const style = format.numberStyle ?? 'number';
  // Accounting writes its own parentheses.
  const parens = format.negative === 'parens' && value < 0 && style !== 'accounting';
  const n = parens ? -value : value;
  let text: string;
  if (style === 'tick32' || style === 'tick128' || style === 'tick256') {
    text = formatTicks(n, style === 'tick32' ? 2 : style === 'tick128' ? 4 : 8);
  } else if (style === 'duration') {
    text = formatDuration(n, format.decimals);
  } else {
    const scale = format.scale && style !== 'percent' && style !== 'bps' ? format.scale : undefined;
    const scaled = scale ? n / SCALE[scale] : n;
    const d = format.decimals;
    const digits = (fallback: number | undefined) => {
      const k = d ?? fallback;
      return k == null ? { maximumFractionDigits: MAX_DECIMALS } : { minimumFractionDigits: k, maximumFractionDigits: k };
    };
    const grouping = style === 'number' ? !!format.thousands : style !== 'scientific';
    const currency = format.currency ?? 'USD';
    const key = `${style}|${d ?? ''}|${grouping ? 1 : 0}|${currency}`;
    switch (style) {
      case 'currency':
        text = intl(key, { style: 'currency', currency, useGrouping: grouping, ...(d == null ? {} : digits(d)) }).format(scaled);
        break;
      case 'accounting':
        text = intl(key, { style: 'currency', currency, currencySign: 'accounting', useGrouping: grouping, ...(d == null ? {} : digits(d)) }).format(scaled);
        break;
      case 'percent':
        text = intl(key, { style: 'percent', useGrouping: grouping, ...digits(2) }).format(scaled);
        break;
      case 'bps':
        text = `${intl(key, { useGrouping: grouping, ...digits(0) }).format(scaled * 10_000)} bp`;
        break;
      case 'scientific':
        text = intl(key, { notation: 'scientific', ...digits(2) }).format(scaled);
        break;
      default:
        text = intl(key, { useGrouping: grouping, ...digits(undefined) }).format(scaled);
    }
    if (scale) text += scale;
  }
  text = `${format.prefix ?? ''}${text}${format.suffix ?? ''}`;
  return parens ? `(${text})` : text;
}

/**
 * How a format goes into an Excel file: the number format code, and a factor to multiply the value
 * by first (basis points, durations in days). `undefined` when Excel can't write it (ticks, or
 * decimals left to the value): then the file gets the text the grid shows.
 */
export function excelFormat(f: ColumnFormat): { code: string; factor?: number; date?: true } | undefined {
  if (f.code) return isDateCode(f.code) ? { code: f.code, date: true } : { code: f.code };
  const style = f.numberStyle ?? 'number';
  if (style === 'tick32' || style === 'tick128' || style === 'tick256') return undefined;
  if (style === 'duration') return { code: `[h]:mm:ss${f.decimals ? `.${'0'.repeat(f.decimals)}` : ''}`, factor: 1 / 86_400 };
  const money = style === 'currency' || style === 'accounting';
  const minor = money ? intl(`minor|${f.currency ?? 'USD'}`, { style: 'currency', currency: f.currency ?? 'USD' }).resolvedOptions().maximumFractionDigits : undefined;
  const decimals = f.decimals ?? (style === 'percent' || style === 'scientific' ? 2 : style === 'bps' ? 0 : minor);
  const plain = style === 'number' && !f.thousands && !f.scale && !f.negative && !f.prefix && !f.suffix && !f.signColors;
  if (decimals == null) return plain ? { code: 'General' } : undefined;
  const quote = (s: string) => (s ? `"${s.replace(/"/g, '')}"` : '');
  const grouping = style === 'number' ? !!f.thousands : style !== 'scientific';
  let num = `${grouping ? '#,##0' : '0'}${decimals ? `.${'0'.repeat(decimals)}` : ''}`;
  if (style === 'scientific') num += 'E+00';
  if (style === 'percent') num += '%';
  const scale = f.scale && style !== 'percent' && style !== 'bps' ? f.scale : undefined;
  if (scale) num += `${','.repeat({ K: 1, M: 2, B: 3 }[scale])}${quote(scale)}`;
  if (style === 'bps') num += quote(' bp');
  if (money) {
    const parts = intl(`sym|${f.currency ?? 'USD'}`, { style: 'currency', currency: f.currency ?? 'USD' }).formatToParts(1);
    const sym = parts.find((p) => p.type === 'currency')?.value ?? '';
    const before = parts.findIndex((p) => p.type === 'currency') < parts.findIndex((p) => p.type === 'integer');
    num = before ? `${quote(sym)}${num}` : `${num}${quote(` ${sym}`)}`;
  }
  const body = `${quote(f.prefix ?? '')}${num}${quote(f.suffix ?? '')}`;
  const negative = f.negative === 'parens' || style === 'accounting' ? `(${body})` : `-${body}`;
  const code = f.signColors ? `[Color10]${body};[Red]${negative};${body}` : negative === `-${body}` ? body : `${body};${negative}`;
  return style === 'bps' ? { code, factor: 10_000 } : { code };
}
