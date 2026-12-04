/**
 * Excel number format codes, as a column's `code`: `#,##0.00;[Red](#,##0.00);"-"` for numbers,
 * `dd-mmm-yyyy hh:mm` for dates and times. Sections are positive;negative;zero;text. A section's
 * color tag ([Red], [Green], [Blue], …) colors the cell. Numbers support 0 # ? placeholders,
 * thousands separators, scaling by trailing commas, %, E+00, quoted text, \x and [$€-409]. Dates
 * take a Date, an ISO string, a time of day (`14:30:00.088`) or epoch milliseconds.
 */

type Token = { lit: string } | { num: string } | { date: string } | { text: true };
interface Section {
  tokens: Token[];
  color?: string;
  isDate: boolean;
}

const COLORS: Record<string, string> = {
  red: 'var(--negative, #dc2626)',
  green: 'var(--positive, #16a34a)',
  blue: 'var(--info, #2563eb)',
  black: 'var(--foreground, #181d1f)',
  white: '#ffffff',
  yellow: 'var(--warning, #d4a017)',
  magenta: '#c026d3',
  cyan: '#0891b2',
};

const cache = new Map<string, Section[]>();

/** Splits a code into sections and tokens; throws a plain-words error when it can't be read. */
export function parseCode(code: string): Section[] {
  const hit = cache.get(code);
  if (hit) return hit;
  const sections: Section[] = [];
  let tokens: Token[] = [];
  let color: string | undefined;
  let lit = '';
  const flush = () => {
    if (lit) tokens.push({ lit });
    lit = '';
  };
  const close = () => {
    flush();
    sections.push({ tokens, color, isDate: tokens.some((t) => 'date' in t) });
    tokens = [];
    color = undefined;
  };
  for (let i = 0; i < code.length; i++) {
    const c = code[i]!;
    if (c === '"') {
      const end = code.indexOf('"', i + 1);
      if (end < 0) throw new Error('A quote is not closed');
      lit += code.slice(i + 1, end);
      i = end;
    } else if (c === '\\') {
      lit += code[++i] ?? '';
    } else if (c === '_') {
      lit += ' ';
      i++;
    } else if (c === '*') {
      i++;
    } else if (c === '[') {
      const end = code.indexOf(']', i);
      if (end < 0) throw new Error('A [ is not closed');
      const tag = code.slice(i + 1, end);
      if (tag.startsWith('$')) lit += tag.slice(1).split('-')[0];
      else if (COLORS[tag.toLowerCase()]) color = COLORS[tag.toLowerCase()];
      else if (/^color\d{1,2}$/i.test(tag)) color = undefined;
      else throw new Error(`Unknown [${tag}]`);
      i = end;
    } else if (c === ';') {
      close();
    } else if (c === '@') {
      flush();
      tokens.push({ text: true });
    } else if ('0#?'.includes(c) || (c === '.' && /[0#?]/.test(code[i + 1] ?? '') && !tokens.some((t) => 'date' in t))) {
      flush();
      let j = i;
      while (j < code.length && ('0#?,.%'.includes(code[j]!) || (/[eE]/.test(code[j]!) && /[+-]/.test(code[j + 1] ?? '')))) j += /[eE]/.test(code[j]!) ? 2 : 1;
      tokens.push({ num: code.slice(i, j) });
      i = j - 1;
    } else if (/[ymdhsAa]/.test(c)) {
      const am = /^(AM\/PM|A\/P)/i.exec(code.slice(i));
      if (am) {
        flush();
        tokens.push({ date: am[0].toUpperCase() });
        i += am[0].length - 1;
        continue;
      }
      if (c === 'a' || c === 'A') {
        lit += c;
        continue;
      }
      let j = i;
      while (code[j]?.toLowerCase() === c.toLowerCase()) j++;
      let tok = code.slice(i, j).toLowerCase();
      // Fractional seconds: s.000
      if (tok[0] === 's' && code[j] === '.' && code[j + 1] === '0') {
        let k = j + 1;
        while (code[k] === '0') k++;
        tok += code.slice(j, k);
        j = k;
      }
      flush();
      tokens.push({ date: tok });
      i = j - 1;
    } else if (c === ',' || c === '%') {
      // A separator or percent outside a number block: keep as text.
      lit += c;
    } else {
      lit += c;
    }
  }
  close();
  if (sections.length > 4) throw new Error('At most four sections: positive;negative;zero;text');
  // m after h, or before s, is minutes.
  for (const s of sections) {
    const dates = s.tokens.flatMap((t, i) => ('date' in t ? [i] : []));
    dates.forEach((i, n) => {
      const t = s.tokens[i] as { date: string };
      if (t.date[0] !== 'm' || t.date.length > 2) return;
      const prev = dates[n - 1] !== undefined ? (s.tokens[dates[n - 1]!] as { date: string }).date : '';
      const next = dates[n + 1] !== undefined ? (s.tokens[dates[n + 1]!] as { date: string }).date : '';
      if (prev[0] === 'h' || next[0] === 's') t.date = t.date === 'mm' ? 'MM' : 'M';
    });
  }
  if (cache.size > 500) cache.clear();
  cache.set(code, sections);
  return sections;
}

/** Why a code can't be used, or `undefined` when it can. */
export function codeIssue(code: string): string | undefined {
  try {
    parseCode(code);
    return undefined;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Whether the code writes dates and times. */
export const isDateCode = (code: string): boolean => parseCode(code).some((s) => s.isDate);

const TIME_ONLY = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

/** A Date from a Date, epoch milliseconds, an ISO date or a time of day; `undefined` when it isn't one. */
export function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  if (typeof value === 'number') return Number.isFinite(value) ? new Date(value) : undefined;
  if (typeof value !== 'string' || !value.trim()) return undefined;
  // A date alone is a local date, not midnight UTC.
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (day) return new Date(+day[1]!, +day[2]! - 1, +day[3]!);
  const t = TIME_ONLY.exec(value.trim());
  if (t) {
    const d = new Date(1970, 0, 1, +t[1]!, +t[2]!, +(t[3] ?? 0), +(t[4] ?? '0').padEnd(3, '0'));
    return d;
  }
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : new Date(ms);
}

const names = new Map<string, string[]>();
function nameList(kind: 'long' | 'short', what: 'month' | 'weekday'): string[] {
  const key = `${what}|${kind}`;
  let list = names.get(key);
  if (!list) {
    const f = new Intl.DateTimeFormat(undefined, what === 'month' ? { month: kind, timeZone: 'UTC' } : { weekday: kind, timeZone: 'UTC' });
    // 2023-01-01 was a Sunday.
    list = Array.from({ length: what === 'month' ? 12 : 7 }, (_, i) => f.format(what === 'month' ? Date.UTC(2023, i, 1) : Date.UTC(2023, 0, 1 + i)));
    names.set(key, list);
  }
  return list;
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');

function writeDate(d: Date, s: Section): string {
  const twelve = s.tokens.some((t) => 'date' in t && t.date.includes('/'));
  return s.tokens
    .map((t) => {
      if ('lit' in t) return t.lit;
      if (!('date' in t)) return '';
      const h = d.getHours();
      switch (t.date) {
        case 'yyyy':
        case 'yyy':
          return String(d.getFullYear());
        case 'yy':
        case 'y':
          return pad(d.getFullYear() % 100, 2);
        case 'mmmmm':
          return nameList('long', 'month')[d.getMonth()]!.charAt(0);
        case 'mmmm':
          return nameList('long', 'month')[d.getMonth()]!;
        case 'mmm':
          return nameList('short', 'month')[d.getMonth()]!;
        case 'mm':
          return pad(d.getMonth() + 1, 2);
        case 'm':
          return String(d.getMonth() + 1);
        case 'dddd':
          return nameList('long', 'weekday')[d.getDay()]!;
        case 'ddd':
          return nameList('short', 'weekday')[d.getDay()]!;
        case 'dd':
          return pad(d.getDate(), 2);
        case 'd':
          return String(d.getDate());
        case 'hh':
          return pad(twelve ? h % 12 || 12 : h, 2);
        case 'h':
          return String(twelve ? h % 12 || 12 : h);
        case 'MM':
          return pad(d.getMinutes(), 2);
        case 'M':
          return String(d.getMinutes());
        case 'AM/PM':
          return h < 12 ? 'AM' : 'PM';
        case 'A/P':
          return h < 12 ? 'A' : 'P';
        default: {
          if (t.date[0] !== 's') return t.date;
          const [secs, frac] = t.date.split('.');
          const out = secs!.length > 1 ? pad(d.getSeconds(), 2) : String(d.getSeconds());
          return frac ? `${out}.${pad(d.getMilliseconds(), 3).slice(0, frac.length).padEnd(frac.length, '0')}` : out;
        }
      }
    })
    .join('');
}

function writeNumber(value: number, pattern: string): string {
  return writeDigits(value, pattern) + '%'.repeat((pattern.match(/%/g) ?? []).length);
}

function writeDigits(value: number, pattern: string): string {
  let p = pattern;
  let n = value;
  const percents = (p.match(/%/g) ?? []).length;
  n *= 100 ** percents;
  p = p.replace(/%/g, '');
  const exp = /[eE]([+-])([0#]+)$/.exec(p);
  if (exp) p = p.slice(0, exp.index);
  // Commas after the last placeholder of the integer or the decimals divide by a thousand each.
  p = p.replace(/,+(?=\.|$)/g, (commas) => ((n /= 1000 ** commas.length), ''));
  const [int = '', dec = ''] = p.split('.');
  const grouping = int.includes(',');
  const minInt = (int.match(/0/g) ?? []).length;
  const maxDec = (dec.match(/[0#?]/g) ?? []).length;
  const minDec = (dec.match(/0/g) ?? []).length;
  if (exp) {
    const e = n === 0 ? 0 : Math.floor(Math.log10(Math.abs(n)));
    const mant = n / 10 ** e;
    const m = mant.toFixed(maxDec);
    const ep = pad(Math.abs(e), exp[2]!.length);
    return `${m}E${e < 0 ? '-' : exp[1] === '+' ? '+' : ''}${ep}`;
  }
  let text = new Intl.NumberFormat('en-US', { useGrouping: grouping, minimumFractionDigits: minDec, maximumFractionDigits: maxDec, minimumIntegerDigits: Math.max(1, minInt) }).format(n);
  if (minInt === 0 && /^0\./.test(text)) text = text.slice(1);
  if (minInt === 0 && text === '0') text = '';
  return text;
}

/** Writes a value with a code, and the color its section gives, if any. */
export function formatCode(value: unknown, code: string): { text: string; color?: string } {
  const sections = parseCode(code);
  if (sections.some((s) => s.isDate)) {
    const d = toDate(value);
    const s = sections.find((x) => x.isDate)!;
    return d ? { text: writeDate(d, s), color: s.color } : { text: value == null ? '' : String(value) };
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    const s = sections[3] ?? sections.find((x) => x.tokens.some((t) => 'text' in t));
    const text = value == null ? '' : String(value);
    if (!s) return { text };
    return { text: s.tokens.map((t) => ('lit' in t ? t.lit : 'text' in t ? text : '')).join(''), color: s.color };
  }
  let s = sections[0]!;
  let n = value;
  let sign = '';
  if (value < 0) {
    if (sections[1]) ((s = sections[1]), (n = -value));
    else sign = '-';
    n = Math.abs(value);
  } else if (value === 0 && sections[2]) s = sections[2];
  const text = s.tokens.map((t) => ('lit' in t ? t.lit : 'num' in t ? writeNumber(n, t.num) : '')).join('');
  return { text: sign + text, color: s.color };
}
