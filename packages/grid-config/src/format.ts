import { z } from 'zod';

import { codeIssue } from './code';

export type CellAlign = 'left' | 'center' | 'right';

export type CellSide = 'top' | 'right' | 'bottom' | 'left';

/** Which side(s) of each cell get a border: all, one side, or a list of sides. */
export type CellBorder = 'all' | CellSide | CellSide[];

export type BorderStyle = 'solid' | 'dashed' | 'dotted';
export type TextCase = 'upper' | 'lower' | 'capitalize';

/**
 * How numbers are written. `tick32` is the bond convention of whole points and 32nds, to the half
 * (99.515625 → `99-16+`); `tick128` and `tick256` add a digit for quarters and eighths of a 32nd
 * (`99-162`). `bps` shows basis points (0.0125 → `125 bp`); `accounting` is currency with
 * negatives in parentheses; `duration` writes seconds as hours, minutes and seconds (`1:02:03`).
 */
export type NumberStyle = 'number' | 'currency' | 'accounting' | 'percent' | 'bps' | 'scientific' | 'tick32' | 'tick128' | 'tick256' | 'duration';

/** Text styling, for a column's cells or for its header. */
export interface TextFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: CellAlign;
  /** Font size in px. */
  fontSize?: number;
  /** Text color: any CSS color, e.g. `var(--positive)`. */
  color?: string;
  /** Fill color: any CSS color. */
  background?: string;
  /** `mono` for figures that line up; unset follows the grid. */
  fontFamily?: 'sans' | 'mono';
  /** Medium or semibold. `bold` wins over it. */
  weight?: 500 | 600;
  textCase?: TextCase;
  border?: CellBorder;
  /** Border width in px; default 1. */
  borderWidth?: 1 | 2 | 3;
  borderStyle?: BorderStyle;
  /** Border color; default a muted version of the text color. */
  borderColor?: string;
}

/** Formatting applied to every cell of one column. */
export interface ColumnFormat extends TextFormat {
  numberStyle?: NumberStyle;
  /** ISO 4217 currency for `currency` and `accounting`; default USD. */
  currency?: string;
  /**
   * An Excel number format code, over everything else about how the value is written:
   * `#,##0.00;[Red](#,##0.00)`, or a date and time such as `dd-mmm-yyyy hh:mm`.
   */
  code?: string;
  /** Fixed number of decimal places for numbers. */
  decimals?: number;
  /** Show thousands separators for numbers. */
  thousands?: boolean;
  /** Color numbers by sign: positive green, negative red. */
  signColors?: boolean;
  /** Show numbers in thousands, millions or billions: 1,250,000 → 1.25M. */
  scale?: 'K' | 'M' | 'B';
  /** Write negative numbers in parentheses: (1.00). */
  negative?: 'parens';
  /** Text before and after the number, e.g. `$` or ` bp`. */
  prefix?: string;
  suffix?: string;
  /** Text styling for the column's header, separate from its cells. */
  header?: TextFormat;
}

/** How a number is written, without its look: what a rule can change for the cells it matches. */
export type ValueFormat = Pick<ColumnFormat, 'numberStyle' | 'currency' | 'code' | 'decimals' | 'thousands' | 'scale' | 'negative' | 'prefix' | 'suffix'>;
/** Changes to a value format: a value sets the key, `null` removes it. */
export type ValueFormatPatch = { [K in keyof ValueFormat]?: ValueFormat[K] | null };

/** Changes to a text format: a value sets the key, `null` removes it. */
export type TextPatch = { [K in keyof TextFormat]?: TextFormat[K] | null };

/** Changes to a column's cell and number format (not its header): a value sets, `null` removes. */
export type FormatPatch = { [K in Exclude<keyof ColumnFormat, 'header'>]?: ColumnFormat[K] | null };

export const MAX_DECIMALS = 10;
export const DEFAULT_FONT_SIZE = 12;

/**
 * A CSS color as the format toolbar writes it: a name, hex, a color function, or `var(--token)`.
 * Colors end up inside a stylesheet, so anything that could close a rule, start another, or load a
 * resource is refused, whoever supplies the layout (an imported file, an MCP client, the assistant).
 */
export const cssColor = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9#(),.%\s\-/_]+$/, 'Not a CSS color')
  .refine((v) => !/url\(|image|expression|attr\(/i.test(v), 'Not a CSS color');

const side = z.enum(['top', 'right', 'bottom', 'left']);

const textShape = {
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  align: z.enum(['left', 'center', 'right']),
  fontSize: z.number().int().min(6).max(72),
  color: cssColor,
  background: cssColor,
  fontFamily: z.enum(['sans', 'mono']),
  weight: z.union([z.literal(500), z.literal(600)]),
  textCase: z.enum(['upper', 'lower', 'capitalize']),
  border: z.union([z.literal('all'), side, z.array(side).min(1).max(4)]),
  borderWidth: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  borderStyle: z.enum(['solid', 'dashed', 'dotted']),
  borderColor: cssColor,
};

const numberShape = {
  numberStyle: z.enum(['number', 'currency', 'accounting', 'percent', 'bps', 'scientific', 'tick32', 'tick128', 'tick256', 'duration']),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'A three-letter ISO currency code, such as EUR')
    .refine((c) => {
      try {
        return !!new Intl.NumberFormat('en', { style: 'currency', currency: c });
      } catch {
        return false;
      }
    }, 'Not a currency this browser knows'),
  code: z
    .string()
    .min(1)
    .max(100)
    .superRefine((c, ctx) => {
      const issue = codeIssue(c);
      if (issue) ctx.addIssue({ code: 'custom', message: issue });
    }),
  decimals: z.number().int().min(0).max(MAX_DECIMALS),
  thousands: z.boolean(),
  signColors: z.boolean(),
  scale: z.enum(['K', 'M', 'B']),
  negative: z.literal('parens'),
  // Written into cell text by the value formatter, never into CSS.
  prefix: z.string().min(1).max(12),
  suffix: z.string().min(1).max(12),
};

type Shape = Record<string, z.ZodType>;
const patchOf = <S extends Shape>(shape: S) =>
  z.strictObject(Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, s.nullable().optional()])) as { [K in keyof S]: z.ZodOptional<z.ZodNullable<S[K]>> });

export const textFormatSchema: z.ZodType<TextFormat> = z.strictObject(textShape).partial();
export const columnFormatSchema: z.ZodType<ColumnFormat> = z
  .strictObject({ ...textShape, ...numberShape, header: textFormatSchema })
  .partial();
export const textPatchSchema: z.ZodType<TextPatch> = patchOf(textShape);
const { signColors: _signColors, ...valueShape } = numberShape;
export const valueFormatSchema: z.ZodType<ValueFormat> = z.strictObject(valueShape).partial();
export const valueFormatPatchSchema: z.ZodType<ValueFormatPatch> = patchOf(valueShape);
export const formatPatchSchema: z.ZodType<FormatPatch> = patchOf({ ...textShape, ...numberShape });

/**
 * The format without keys that are `undefined`, `null` or `false`, and without an empty header.
 * `undefined` when nothing is left, so "no format" has one representation.
 */
export function compactFormat<T extends ColumnFormat | TextFormat>(format: T | undefined): T | undefined {
  if (!format) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(format)) {
    if (key === 'header') {
      const header = compactFormat(value as TextFormat | undefined);
      if (header) out.header = header;
    } else if (value !== undefined && value !== null && value !== false) {
      out[key] = value;
    }
  }
  return Object.keys(out).length ? (out as T) : undefined;
}

/** Structural equality for plain JSON values. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
