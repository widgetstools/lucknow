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
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  // Round to the nearest half 32nd first, so 99.99 becomes 100-00 rather than 99-32.
  const halves = Math.round(abs * 64);
  const whole = Math.floor(halves / 64);
  const rest = halves - whole * 64;
  const ticks = Math.floor(rest / 2);
  return `${sign}${whole}-${String(ticks).padStart(2, '0')}${rest % 2 ? '+' : ''}`;
}

const SCALE = { K: 1e3, M: 1e6, B: 1e9 } as const;

/** Writes a number the way the column's format says: style, decimals, scale, sign and affixes. */
export function formatNumber(value: number, format: ColumnFormat): string {
  const style = format.numberStyle ?? 'number';
  const parens = format.negative === 'parens' && value < 0;
  const n = parens ? -value : value;
  let text: string;
  if (style === 'tick32') {
    text = formatTick32(n);
  } else {
    const scale = format.scale && style !== 'percent' && style !== 'bps' ? format.scale : undefined;
    const scaled = scale ? n / SCALE[scale] : n;
    const d = format.decimals;
    const digits = (fallback: number | undefined) => {
      const k = d ?? fallback;
      return k == null ? { maximumFractionDigits: MAX_DECIMALS } : { minimumFractionDigits: k, maximumFractionDigits: k };
    };
    const grouping = style === 'number' ? !!format.thousands : style !== 'scientific';
    const key = `${style}|${d ?? ''}|${grouping ? 1 : 0}`;
    switch (style) {
      case 'currency':
        text = intl(key, { style: 'currency', currency: 'USD', useGrouping: grouping, ...digits(2) }).format(scaled);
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
