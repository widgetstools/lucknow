import { parse } from '../expr/syntax';
import { OPTION_KINDS } from './kinds.gen';
import type { OptionKind } from './types';

export { AG_GRID_VERSION, OPTION_KINDS } from './kinds.gen';

/** An option's kind, whether it only applies at creation, and its choices; undefined for no such option. */
export function optionKind(name: string): { kind: OptionKind; initial: boolean; values?: readonly (string | number | boolean)[] } | undefined {
  const k = Object.hasOwn(OPTION_KINDS, name) ? OPTION_KINDS[name] : undefined;
  return k && { kind: k[0], initial: k[1] === 1, ...(k[2] && { values: k[2] }) };
}

/** Why a layout can't set this option to this value, or null when it can. */
export function optionIssue(name: string, value: unknown): string | null {
  const k = optionKind(name);
  if (!k) return `There is no grid option “${name}”`;
  switch (k.kind) {
    case 'code':
      return `${name} takes a function or component: set it in code`;
    case 'managed':
      return `${name} is set by the app or the layout itself`;
    case 'boolean':
      return typeof value === 'boolean' ? null : `${name} is true or false`;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : `${name} is a number`;
    case 'string':
      return typeof value === 'string' ? null : `${name} is text`;
    case 'enum':
      return k.values!.includes(value as string) ? null : `${name} is one of ${k.values!.map((v) => JSON.stringify(v)).join(', ')}`;
    case 'expression':
      if (typeof value !== 'string' || !value.trim()) return `${name} is an expression`;
      try {
        parse(value);
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : 'Not an expression';
      }
    case 'json':
      return value === undefined ? `${name} needs a value` : null;
  }
}
