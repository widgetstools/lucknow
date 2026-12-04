/**
 * How an option is edited: a switch, a number, text, one of some choices, JSON, an expression over
 * the row; or not here at all: `code` (a function, set in code) and `managed` (set by the app or the
 * layout itself).
 */
export type OptionKind = 'boolean' | 'number' | 'string' | 'enum' | 'json' | 'expression' | 'code' | 'managed';

/** One grid option, as the catalogue describes it. */
export interface OptionInfo {
  name: string;
  kind: OptionKind;
  /** Enum: the choices. */
  values?: (string | number | boolean)[];
  /** Expression: what it returns. */
  returns?: 'number';
  /** Only read when the grid is created: changing it rebuilds the grid. */
  initial?: true;
  description: string;
  default?: string;
  /** The AG Grid module it belongs to, in words: "Row selection". "Core" when none. */
  group: string;
  /** Why it can't be edited here, or what to know first. */
  note?: string;
}
