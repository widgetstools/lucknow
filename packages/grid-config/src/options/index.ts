/**
 * The grid options catalogue: every current AG Grid option with its description, default, module
 * and how it is edited. A separate entry (`@widgetstools/grid-config/options`), so only the studio and
 * tools that search options load it.
 */
import { OPTION_CATALOGUE } from './catalogue.gen';
import type { OptionInfo } from './types';

export { OPTION_CATALOGUE };
export type { OptionInfo, OptionKind } from './types';

const BY_NAME = new Map(OPTION_CATALOGUE.map((o) => [o.name, o]));

/** One option by name. */
export const describeOption = (name: string): OptionInfo | undefined => BY_NAME.get(name);

/** Words in a name: rowHeight → row height. */
const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

/**
 * Options matching every word of the query, in the name first, then the description or module:
 * "row height" finds rowHeight, getRowHeight and headerHeight's neighbours, best first.
 */
export function searchOptions(query: string, options: readonly OptionInfo[] = OPTION_CATALOGUE): OptionInfo[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [...options];
  const scored: [OptionInfo, number][] = [];
  for (const o of options) {
    const name = `${o.name.toLowerCase()} ${words(o.name)}`;
    const rest = `${o.description} ${o.group}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (name.includes(t))
        score += words(o.name)
          .split(' ')
          .some((w) => w.startsWith(t))
          ? 3
          : 2;
      else if (rest.includes(t)) score += 1;
      else {
        score = 0;
        break;
      }
    }
    // An exact name wins; then a name that starts with the first word.
    const lower = o.name.toLowerCase();
    if (score) scored.push([o, score + (lower === terms.join('') ? 10 : 0) + (lower.startsWith(terms[0]!) ? 1 : 0)]);
  }
  // Ties: the most used first, in their order, then by name.
  return scored.sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]) || a[0].name.localeCompare(b[0].name)).map(([o]) => o);
}

/** The options people change most, for the panel's "Most used" view. */
export const MOST_USED = [
  'rowHeight',
  'headerHeight',
  'getRowHeight',
  'animateRows',
  'domLayout',
  'pagination',
  'paginationPageSize',
  'rowGroupPanelShow',
  'groupDisplayType',
  'grandTotalRow',
  'enableCellTextSelection',
  'suppressCellFocus',
  'singleClickEdit',
  'stopEditingWhenCellsLoseFocus',
  'enterNavigatesVertically',
  'tooltipShowDelay',
  'rowBuffer',
  'suppressColumnVirtualisation',
  'suppressMovableColumns',
  'enableRtl',
] as const;
const USED = new Map<string, number>(MOST_USED.map((n, i) => [n, i]));
const rank = (o: OptionInfo) => USED.get(o.name) ?? MOST_USED.length;
