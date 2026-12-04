/**
 * Generates the grid options catalogue from AG Grid's own type definitions, so there is no
 * hand-written entry per option. No TypeScript API needed: the declarations are regular. Run after upgrading AG Grid: `npm run gen:options`.
 *
 * Writes src/options/kinds.gen.ts (small: each current option's kind, choices and whether it only
 * applies at creation; in the main entry, for checking operations) and src/options/catalogue.gen.ts
 * (descriptions, defaults and modules; in the `/options` entry, loaded with the studio).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// The package's exports hide package.json: find its folder from the main file.
let agRoot = dirname(require.resolve('ag-grid-community'));
while (!agRoot.endsWith('ag-grid-community')) agRoot = dirname(agRoot);
const file = resolve(agRoot, 'dist/types/src/entities/gridOptions.d.ts');
const { version } = JSON.parse(readFileSync(resolve(agRoot, 'package.json'), 'utf8'));

/** Set by the app or by the layout itself: listed, never edited here. */
const MANAGED = {
  rowData: 'The rows come from the app.',
  columnDefs: 'Columns come from the app; the layout changes them column by column.',
  defaultColDef: 'Set by the app; the edit toolbar switches editable.',
  context: 'Set by the app.',
  initialState: 'Saved layouts keep the grid state.',
  theme: 'The design system sets the theme.',
  rowClassRules: 'Rules in the layout add to the app’s own.',
  pinnedTopRowData: 'Rows come from the app.',
  pinnedBottomRowData: 'Rows come from the app.',
};
/** Callbacks a layout can give as an expression over the row, with the type they return. */
const EXPRESSIONS = { getRowHeight: 'number' };
/** Components, renderers, data sources and elements: objects only code can give, whatever their type says. */
const CODE_NAMES = /(Renderer|Component|Datasource|DataSource|Parent|Handlers)$|^(components|datasource)$/;

// AG Grid's declarations are regular: a JSDoc block, then `name?: Type;` on one line. Named types
// are looked up in the package's other declaration files.
const read = (f) => readFileSync(f, 'utf8');
const aliases = new Map();
const interfaces = new Map();
for (const f of readdirSync(resolve(agRoot, 'dist/types'), { recursive: true })) {
  if (!f.endsWith('.d.ts')) continue;
  const text = read(resolve(agRoot, 'dist/types', f));
  // Top-level statements start at column 0; a type's body runs to the next one.
  for (const chunk of text.split(/\n(?=export |import |declare |interface |type )/)) {
    const stmt = chunk.split(/\n(?=\/\*\*|\/\/)/)[0];
    const alias = stmt.match(/^export (?:declare )?type (\w+)(?:<.*?>)? = ([\s\S]*);\s*$/);
    if (alias) aliases.set(alias[1], alias[2]);
    const iface = stmt.match(/^export interface (\w+)[^{]*\{\n([\s\S]*)\n\}/);
    if (iface) interfaces.set(iface[1], iface[2]);
  }
}

/** Splits a type at its top-level `|`, outside brackets and quotes. */
function union(text) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) quote = c === quote ? '' : quote;
    else if (c === "'" || c === '"') quote = c;
    else if ('<({['.includes(c)) depth++;
    else if ('>)}]'.includes(c) && text[i - 1] !== '=') depth--;
    else if (c === '|' && depth === 0) (parts.push(text.slice(at, i)), (at = i + 1));
  }
  parts.push(text.slice(at));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** One union member: boolean, number, string, a literal, function, or object. */
function part(p, seen = new Set()) {
  if (p === 'undefined' || p === 'null' || p === 'void') return [];
  if (p === 'boolean') return ['boolean'];
  if (p === 'true' || p === 'false') return [{ value: p === 'true' }];
  if (p === 'number' || p === 'string') return [p];
  if (/^'.*'$|^".*"$/.test(p)) return [{ value: p.slice(1, -1) }];
  if (/^-?\d+(\.\d+)?$/.test(p)) return [{ value: Number(p) }];
  if (p.includes('=>')) return ['function'];
  if (/^\(.*\)$/.test(p)) return union(p.slice(1, -1)).flatMap((x) => part(x, seen));
  const name = p.replace(/<.*>$/s, '');
  if (!/^\w+$/.test(name) || seen.has(name)) return ['object'];
  seen.add(name);
  if (aliases.has(name)) return union(aliases.get(name)).flatMap((x) => part(x, seen));
  if (interfaces.has(name)) return [/^\s*(?:<[^>]*>)?\(/m.test(interfaces.get(name)) ? 'function' : 'object'];
  return ['object'];
}

function kindOf(text) {
  const parts = union(text).flatMap((p) => part(p));
  if (parts.includes('function')) return { kind: 'code' };
  if (parts.every((p) => p === 'boolean' || typeof p.value === 'boolean')) return { kind: 'boolean' };
  if (parts.length === 1 && (parts[0] === 'number' || parts[0] === 'string')) return { kind: parts[0] };
  if (parts.every((p) => typeof p === 'object') || (parts.every((p) => p === 'boolean' || typeof p === 'object') && parts.includes('boolean'))) {
    const values = parts.flatMap((p) => (p === 'boolean' ? [true, false] : [p.value]));
    return { kind: 'enum', values: [...new Set(values)] };
  }
  return { kind: 'json' };
}

const plain = (s) =>
  s
    .replace(/\{@link ([^}|]+)(?:\|[^}]*)?\}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
const group = (module) =>
  module
    ? module
        .split(/[\s/]/)[0]
        .replace(/`/g, '')
        .replace(/Module$/, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/^(\w)(.*)$/, (_, a, b) => a + b.toLowerCase())
    : 'Core';

const source = read(file);
const body = source.slice(source.indexOf('export interface GridOptions<'));
const block = body.slice(0, body.indexOf('\n}\n'));
const entries = [];
let total = 0;
let deprecated = 0;
for (const m of block.matchAll(/ {4}\/\*\*\n([\s\S]*?) {5}\*\/\n {4}(\w+)\??: (.*);\n/g)) {
  total++;
  const [, docText, name, typeText] = m;
  const lines = docText.split('\n').map((l) => l.replace(/^\s*\* ?/, ''));
  const tags = {};
  const text = [];
  let current = null;
  for (const l of lines) {
    const t = l.match(/^@(\w+)\s*(.*)$/);
    if (t) ((current = t[1]), (tags[current] = t[2]));
    else if (current) tags[current] += ` ${l}`;
    else text.push(l);
  }
  if ('deprecated' in tags) {
    deprecated++;
    continue;
  }
  const k = MANAGED[name]
    ? { kind: 'managed' }
    : EXPRESSIONS[name]
      ? { kind: 'expression', returns: EXPRESSIONS[name] }
      : CODE_NAMES.test(name) || /\bHTMLElement\b/.test(typeText)
        ? { kind: 'code' }
        : kindOf(typeText);
  const paragraph = plain(text.join('\n').split(/\n\s*\n/)[0]);
  entries.push({
    name,
    kind: k.kind,
    ...(k.values && { values: k.values }),
    ...(k.returns && { returns: k.returns }),
    ...('initial' in tags && { initial: true }),
    description: paragraph
      .split(/(?<=\.)\s/)
      .slice(0, 2)
      .join(' ')
      .slice(0, 320),
    ...(tags.default && { default: plain(tags.default) }),
    group: group(tags.agModule && plain(tags.agModule)),
    ...(MANAGED[name] && { note: MANAGED[name] }),
  });
}
entries.sort((a, b) => a.name.localeCompare(b.name));

const header = `// Generated by scripts/options-catalogue.mjs from ag-grid-community ${version} (${total} options, ${deprecated} deprecated left out). Do not edit.\n`;
const kinds = Object.fromEntries(entries.map((e) => [e.name, [e.kind, e.initial ? 1 : 0, ...(e.values ? [e.values] : [])]]));
writeFileSync(
  resolve(here, '../src/options/kinds.gen.ts'),
  `${header}import type { OptionKind } from './types';\n\nexport const AG_GRID_VERSION = '${version}';\n\n/** Each current option: its kind, 1 when it only applies at creation, and its choices. */\nexport const OPTION_KINDS: Record<string, [OptionKind, 0 | 1, (string | number | boolean)[]?]> = ${JSON.stringify(kinds)};\n`,
);
writeFileSync(
  resolve(here, '../src/options/catalogue.gen.ts'),
  `${header}import type { OptionInfo } from './types';\n\nexport const OPTION_CATALOGUE: OptionInfo[] = ${JSON.stringify(entries, null, 1)};\n`,
);
console.log(`${entries.length} current options (${entries.filter((e) => e.initial).length} at creation only), from ${total} in ag-grid-community ${version}`);
const counts = {};
for (const e of entries) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
console.log(counts);
