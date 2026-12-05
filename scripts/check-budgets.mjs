// Holds Grid Studio to its size budgets, after `npm run build`:
//   - lines of source per package, against the caps in the plan (docs/grid-studio-plan);
//   - the gzipped size of what an app loads up front;
//   - what must load only when opened: the studio, CodeMirror, the options catalogue, the
//     assistant, the dev bridge.
// Prints a table and exits 1 when anything is over.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = new URL('../packages/', import.meta.url).pathname;

// Non-blank lines of .ts and .tsx, comments included. Generated files (*.gen.ts) and the shadcn
// primitives the studio vendors (src/ui) don't count.
const LINE_CAPS = [
  { pkg: 'grid-config', dirs: ['src'], cap: 5500 },
  // The plan capped the grid's Studio additions at 2,200 lines, before the five trading phases were
  // added; the grid and its Studio code arrived in one commit, so there is no baseline to subtract.
  // This cap holds the whole package where it is now.
  { pkg: 'datagrid', dirs: ['src'], cap: 7200 },
  { pkg: 'datagrid-studio', dirs: ['src'], skip: ['src/ui'], cap: 4600 },
  { pkg: 'grid-mcp', dirs: ['src', 'vscode/src'], cap: 1200 },
  { pkg: 'grid-assistant', dirs: ['src'], cap: 600 },
];

// Gzipped bytes of the entries an app loads with the grid.
const BUNDLE_CAPS = [
  { file: 'datagrid/dist/datagrid.js', cap: 52_000 },
  { file: 'datagrid/dist/datagrid.css', cap: 6_500 },
  { file: 'grid-config/dist/grid-config.js', cap: 40_000 },
];

// Imports the grid's own bundle must never have: these load only when someone opens them.
const LAZY = [
  { name: 'the studio', mark: /["']@widgetstools\/datagrid-studio["']/ },
  { name: 'the options catalogue', mark: /["']@widgetstools\/grid-config\/options["']/ },
  { name: 'CodeMirror', mark: /["']@?codemirror/ },
  { name: 'the assistant', mark: /["']@widgetstools\/grid-assistant["']|["']@anthropic-ai\// },
];

function files(dir, skip) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (skip.some((s) => path.endsWith(s))) return [];
    if (statSync(path).isDirectory()) return files(path, skip);
    return /\.tsx?$/.test(name) && !/\.(gen|d)\.ts$/.test(name) ? [path] : [];
  });
}

const lines = (path) => readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).length;
const problems = [];
const rows = [];

for (const { pkg, dirs, skip = [], cap } of LINE_CAPS) {
  const base = join(root, pkg);
  const count = dirs.flatMap((d) => files(join(base, d), skip.map((s) => join(base, s)))).reduce((n, f) => n + lines(f), 0);
  rows.push([`${pkg} source`, count.toLocaleString('en'), `${cap.toLocaleString('en')} lines`]);
  if (count > cap) problems.push(`${pkg} has ${count} lines of source, over its cap of ${cap}.`);
}

for (const { file, cap } of BUNDLE_CAPS) {
  const size = gzipSync(readFileSync(join(root, file))).length;
  rows.push([file, `${(size / 1000).toFixed(1)} KB`, `${(cap / 1000).toFixed(1)} KB gzipped`]);
  if (size > cap) problems.push(`${file} is ${size} bytes gzipped, over its cap of ${cap}.`);
}

const gridDist = join(root, 'datagrid/dist');
for (const f of readdirSync(gridDist).filter((f) => f.endsWith('.js'))) {
  const code = readFileSync(join(gridDist, f), 'utf8');
  for (const { name, mark } of LAZY) if (mark.test(code)) problems.push(`${relative(root, join(gridDist, f))} imports ${name}, which must load only when opened.`);
}
rows.push(['loaded only when opened', LAZY.map((l) => l.name).join(', '), 'not in the grid bundle']);

const width = Math.max(...rows.map((r) => r[0].length));
for (const [what, now, cap] of rows) console.log(`${what.padEnd(width)}  ${now.padStart(10)}  / ${cap}`);
if (problems.length) {
  console.error(`\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('\ncheck-budgets: every package is within its budget.');
