import { readdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { applyOp, diffLayouts, emptyLayout, explainOp, layoutFileSchema, layoutSchema, LAYOUT_SCHEMA_VERSION, parseOp, seedSchema, type Layout, type Op } from '@widgetstools/grid-config';
import { applyEdits, findNodeAtLocation, modify, parse, parseTree, printParseErrorCode, type ParseError } from 'jsonc-parser';
import type { ZodError } from 'zod';

/** Something wrong in a file or a request, with where it is. */
export interface Problem {
  path: string;
  message: string;
}

/** A grid's layouts in one file: a seed (`seed.json`) or exported layouts (`*.gridlayout.json`). */
export interface GridFile {
  file: string;
  kind: 'seed' | 'layouts';
  grid: string;
  defaultLayout?: string;
  layouts: { id: string; name: string }[];
}

/** What a set of operations does to a layout in a file, and whether it was written. */
export interface FileEdit {
  file: string;
  grid: string;
  layout: string;
  created: boolean;
  /** One sentence per operation, as the grid's undo and history say it. */
  operations: string[];
  /** The layout before and after, in the grid's change-list words. */
  changes: string[];
  problems: Problem[];
  written: boolean;
}

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'target', '.vitest', '.turbo']);
const FORMAT = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } };
const isSeed = (name: string) => name === 'seed.json' || name.endsWith('.seed.json');
const isLayouts = (name: string) => name.endsWith('.gridlayout.json');

/** Seed and layout files under `root`, as paths relative to it. */
export async function findFiles(root: string, depth = 6): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, left: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.isDirectory() && left > 0 && !SKIP.has(e.name) && !e.name.startsWith('.')) await walk(join(dir, e.name), left - 1);
      else if (e.isFile() && (isSeed(e.name) || isLayouts(e.name))) out.push(relative(root, join(dir, e.name)));
    }
  };
  await walk(root, depth);
  return out.sort();
}

/** A path inside `root` only: tools never read or write elsewhere. */
export function inside(root: string, file: string): string {
  const full = resolve(root, file);
  const rel = relative(root, full);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`${file} is outside the workspace.`);
  return full;
}

async function readJson(root: string, file: string) {
  const text = await readFile(inside(root, file), 'utf8');
  const errors: ParseError[] = [];
  const value = parse(text, errors, { allowTrailingComma: false, disallowComments: true }) as unknown;
  const problems = errors.map((e) => ({ path: `line ${text.slice(0, e.offset).split('\n').length}`, message: printParseErrorCode(e.error) }));
  return { text, value, problems };
}

/** Zod's issues as problems, with JSON paths such as `grids.orders.layouts[0].rules[0].target`. */
export function problemsOf(error: ZodError, prefix = ''): Problem[] {
  return error.issues.map((i) => ({
    path: i.path.reduce<string>((p, k) => (typeof k === 'number' ? `${p}[${k}]` : p ? `${p}.${String(k)}` : String(k)), prefix) || '(file)',
    message: i.message,
  }));
}

/** Checks a seed or layout file against the schema. */
export async function checkFile(root: string, file: string): Promise<Problem[]> {
  const { value, problems } = await readJson(root, file);
  if (problems.length) return problems;
  const r = (isLayouts(file) ? layoutFileSchema : seedSchema).safeParse(value);
  return r.success ? [] : problemsOf(r.error);
}

/** Every grid in the workspace's seed and layout files, with its layouts and the file's problems. */
export async function listGrids(root: string): Promise<(GridFile & { problems: Problem[] })[]> {
  const out: (GridFile & { problems: Problem[] })[] = [];
  for (const file of await findFiles(root)) {
    const { value } = await readJson(root, file).catch(() => ({ value: null }));
    const problems = await checkFile(root, file).catch((e: Error) => [{ path: '(file)', message: e.message }]);
    const v = (value ?? {}) as Record<string, any>;
    if (isLayouts(file)) {
      if (typeof v.grid === 'string') out.push({ file, kind: 'layouts', grid: v.grid, layouts: (v.layouts ?? []).map((l: { name: string }) => ({ id: l.name, name: l.name })), problems });
      continue;
    }
    if (!v.grids || typeof v.grids !== 'object') continue;
    for (const [grid, g] of Object.entries<Record<string, any>>(v.grids)) {
      out.push({
        file,
        kind: 'seed',
        grid,
        ...(g.defaultLayout && { defaultLayout: g.defaultLayout }),
        layouts: (g.layouts ?? []).map((l: { id: string; name: string }) => ({ id: l.id, name: l.name })),
        problems: problems.filter((p) => p.path.startsWith(`grids.${grid}`) || !p.path.startsWith('grids.')),
      });
    }
  }
  return out;
}

/** The one file that has `grid`, or the given file. */
async function locate(root: string, grid: string, file?: string): Promise<string> {
  if (file) return relative(root, inside(root, file));
  const found = (await listGrids(root)).filter((g) => g.grid === grid);
  const files = [...new Set(found.map((g) => g.file))];
  if (files.length === 1) return files[0]!;
  throw new Error(files.length ? `${grid} is in ${files.join(', ')}: say which file.` : `No seed or layout file in the workspace has a grid called ${grid}.`);
}

/** Where a layout sits in a file's JSON, and its raw value. */
function find(value: any, kind: 'seed' | 'layouts', grid: string, layout: string) {
  const list: any[] = (kind === 'seed' ? value?.grids?.[grid]?.layouts : value?.layouts) ?? [];
  const index = list.findIndex((l) => (kind === 'seed' ? l?.id : l?.name) === layout);
  const path = kind === 'seed' ? ['grids', grid, 'layouts'] : ['layouts'];
  return { list, index, path };
}

/** A layout as the file keeps it: in a seed, its id and name and no schema version. */
function asLayout(raw: any, kind: 'seed' | 'layouts') {
  if (kind === 'layouts') return layoutSchema.safeParse(raw?.layout);
  const { id: _i, name: _n, description: _d, ...rest } = raw ?? {};
  return layoutSchema.safeParse({ schemaVersion: LAYOUT_SCHEMA_VERSION, columns: {}, ...rest });
}

function toRaw(layout: Layout, old: any, kind: 'seed' | 'layouts', id: string, name: string) {
  if (kind === 'layouts') return { ...old, name: old?.name ?? name, layout };
  const { schemaVersion: _v, ...rest } = layout;
  const body: Record<string, unknown> = { ...rest };
  if (!Object.keys(layout.columns).length) delete body.columns;
  return { id, name: old?.name ?? name, ...(old?.description && { description: old.description }), ...body };
}

/** The indentation of the line `offset` is on. */
const indentAt = (text: string, offset: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', offset - 1) + 1))![0];

/**
 * Puts `value` in the array at `path`: in place of element `index`, or at the end (-1). Only that
 * element's text changes, written at its own indentation; the rest of the file stays as it was.
 */
function splice(text: string, path: (string | number)[], index: number, value: unknown): string {
  const array = findNodeAtLocation(parseTree(text)!, path);
  if (!array) return applyEdits(text, modify(text, path, [value], FORMAT));
  const items = array.children ?? [];
  const old = items[index];
  const anchor = old ?? items.at(-1);
  const indent = anchor ? indentAt(text, anchor.offset) : `${indentAt(text, array.offset)}  `;
  const json = JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`);
  if (old) return text.slice(0, old.offset) + json + text.slice(old.offset + old.length);
  if (!anchor) return `${text.slice(0, array.offset)}[\n${indent}${json}\n${indentAt(text, array.offset)}]${text.slice(array.offset + array.length)}`;
  const end = anchor.offset + anchor.length;
  return `${text.slice(0, end)},\n${indent}${json}${text.slice(end)}`;
}

/** A layout of a grid, as the file has it. */
export async function getLayout(root: string, grid: string, layout?: string, file?: string): Promise<{ file: string; layout: unknown; problems: Problem[] }> {
  const at = await locate(root, grid, file);
  const kind = isLayouts(at) ? 'layouts' : 'seed';
  const { value } = await readJson(root, at);
  const id = layout ?? (kind === 'seed' ? (value as any)?.grids?.[grid]?.defaultLayout : undefined) ?? find(value, kind, grid, '').list[0]?.[kind === 'seed' ? 'id' : 'name'];
  const { list, index } = find(value, kind, grid, id);
  if (index < 0) throw new Error(`${at} has no layout ${id} for ${grid}. It has: ${list.map((l) => l.id ?? l.name).join(', ') || 'none'}.`);
  const parsed = asLayout(list[index], kind);
  return { file: at, layout: list[index], problems: parsed.success ? [] : problemsOf(parsed.error) };
}

/**
 * Applies operations to one layout in a seed or layout file: checked one by one, then the whole
 * file is checked. A dry run (the default: `dryRun: false` writes) and any problem write nothing. Only that layout changes in the file;
 * a seed's `seedVersion` goes up by one, so users' unsaved edits of the old layout give way.
 */
export async function applyOpsToFile(
  root: string,
  req: { grid: string; layout: string; ops: unknown[]; file?: string; name?: string; dryRun?: boolean; bumpSeedVersion?: boolean },
): Promise<FileEdit> {
  const file = await locate(root, req.grid, req.file);
  const kind = isLayouts(file) ? 'layouts' : 'seed';
  const { text, value, problems: parseProblems } = await readJson(root, file);
  const edit: FileEdit = { file, grid: req.grid, layout: req.layout, created: false, operations: [], changes: [], problems: [...parseProblems], written: false };
  if (parseProblems.length) return edit;

  const { list, index, path } = find(value, kind, req.grid, req.layout);
  edit.created = index < 0;
  if (edit.created && !req.name) {
    edit.problems.push({ path: 'layout', message: `No layout ${req.layout} for ${req.grid}; give a name to make it. It has: ${list.map((l) => l.id ?? l.name).join(', ') || 'none'}.` });
    return edit;
  }
  const start = edit.created ? { success: true as const, data: emptyLayout() } : asLayout(list[index], kind);
  if (!start.success) {
    edit.problems.push(...problemsOf(start.error, `${path.join('.')}[${index}]`));
    return edit;
  }

  const ops: Op[] = [];
  req.ops.forEach((input, i) => {
    try {
      ops.push(parseOp(input));
    } catch (e) {
      const issues = (e as ZodError).issues ? problemsOf(e as ZodError, `ops[${i}]`) : [{ path: `ops[${i}]`, message: (e as Error).message }];
      edit.problems.push(...issues);
    }
  });
  if (edit.problems.length) return edit;

  let after: Layout = start.data;
  for (const op of ops) {
    after = applyOp(after, op);
    edit.operations.push(explainOp(op));
  }
  edit.changes = diffLayouts(start.data, after).map((d) => `${d.subject}: ${d.kind}${d.detail ? ` (${d.detail})` : ''}`);

  const raw = toRaw(after, edit.created ? undefined : list[index], kind, req.layout, req.name ?? req.layout);
  let next = splice(text, path, edit.created ? -1 : index, raw);
  const dry = req.dryRun !== false;
  if (kind === 'seed' && req.bumpSeedVersion !== false && !dry) {
    const v = (value as { seedVersion?: number }).seedVersion;
    if (typeof v === 'number') next = applyEdits(next, modify(next, ['seedVersion'], v + 1, FORMAT));
  }

  const checked = (kind === 'seed' ? seedSchema : layoutFileSchema).safeParse(parse(next));
  if (!checked.success) edit.problems.push(...problemsOf(checked.error));
  if (dry || edit.problems.length) return edit;
  await writeFile(inside(root, file), next);
  edit.written = true;
  return edit;
}
