import { checkExpr, OPERATIONS, layoutJsonSchema, opsJsonSchema, seedJsonSchema, type ExprColumn } from '@widgetstools/grid-config';
import { describeOption, searchOptions } from '@widgetstools/grid-config/options';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import type { Bridge } from './bridge.js';
import { applyOpsToFile, getLayout, listGrids } from './files.js';

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean };
const ok = (value: unknown): Result => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const run =
  <A>(fn: (args: A) => Promise<unknown>) =>
  async (args: A): Promise<Result> => {
    try {
      return ok(await fn(args));
    } catch (e) {
      return { content: [{ type: 'text', text: (e as Error).message }], isError: true };
    }
  };

const OP_NAMES = OPERATIONS.map((d) => d.type).join(', ');
const ops = z.array(z.record(z.string(), z.unknown())).min(1).max(200).describe(`Operations, each {"op": name, ...}. Names: ${OP_NAMES}. get_schema gives each one's fields.`);

/**
 * Grid Studio's MCP server. Design time: reads and edits the layouts in the workspace's `seed.json`
 * and `*.gridlayout.json` files with typed operations, dry run first. Runtime: sends operations to
 * a dev grid on a localhost bridge, where they show as a draft with Apply and Reject. Expressions
 * are the only logic it accepts, never code.
 */
export function createServer({ root, bridge }: { root: string; bridge: Bridge | null }): McpServer {
  const server = new McpServer({ name: 'grid-studio', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  const from = () => server.server.getClientVersion()?.name ?? 'an MCP client';
  // The one connected grid that fits, or none (several fit, or none does).
  const live = (gridId?: string, page?: string) => {
    const grids = (bridge?.list() ?? []).filter((g) => (!gridId || g.gridId === gridId) && (!page || g.href.startsWith(page)));
    return grids.length === 1 ? grids[0] : undefined;
  };
  const page = z.string().optional().describe('The page the grid is on (its href from list_grids), when several pages have that grid.');

  server.registerTool(
    'list_grids',
    { description: 'Lists the grids in the workspace’s seed.json and .gridlayout.json files (with their layouts and any problems in the file), and the dev grids connected now.' },
    run(async () => ({
      files: await listGrids(root),
      live: (bridge?.list() ?? []).map(({ gridId, title, href, rowCount, layoutName }) => ({ gridId, title, href, rowCount, layoutName })),
      ...(bridge?.error && { bridge: bridge.error }),
    })),
  );

  server.registerTool(
    'get_layout',
    {
      description:
        'Gets a layout as JSON: from a seed or layout file (the grid’s default layout unless one is named), or with live: true, the layout a connected dev grid shows now, unsaved changes included.',
      inputSchema: {
        grid: z.string(),
        layout: z.string().optional(),
        file: z.string().optional().describe('Relative to the workspace; needed only when two files have the grid.'),
        live: z.boolean().optional(),
        page,
      },
    },
    run(async ({ grid, layout, file, live: isLive, page: on }) => {
      if (!isLive) return getLayout(root, grid, layout, file);
      const g = live(grid, on);
      if (!g) throw new Error(`No single dev grid ${grid}${on ? ` on ${on}` : ''} is connected: list_grids shows where it is.`);
      return { gridId: g.gridId, layoutName: g.layoutName, layout: g.layout };
    }),
  );

  server.registerTool(
    'get_schema',
    {
      description: 'JSON Schema of the operations (all, or one by name), of a layout, or of seed.json.',
      inputSchema: { of: z.enum(['ops', 'layout', 'seed']), op: z.string().optional().describe('With of: "ops", only this operation, e.g. "rule.add".') },
    },
    run(async ({ of, op }) => {
      if (of === 'layout') return layoutJsonSchema();
      if (of === 'seed') return seedJsonSchema();
      const all = opsJsonSchema() as { oneOf?: unknown[]; anyOf?: unknown[] };
      const list = (all.oneOf ?? all.anyOf ?? []) as { properties?: { op?: { const?: string } } }[];
      if (!op) return list;
      const one = list.find((s) => s.properties?.op?.const === op);
      if (!one) throw new Error(`No operation ${op}. Names: ${OP_NAMES}.`);
      return one;
    }),
  );

  server.registerTool(
    'apply_ops',
    {
      description:
        'Edits one layout in a seed.json or .gridlayout.json file with operations. dryRun (the default) writes nothing and returns what would change and any problems; run again with dryRun: false to write. Only that layout changes in the file, and a seed’s seedVersion goes up by one. Give name to make a new layout.',
      inputSchema: {
        grid: z.string(),
        layout: z.string().describe('The layout’s id in a seed, or its name in a layout file.'),
        ops,
        file: z.string().optional(),
        name: z.string().optional().describe('Makes the layout with this name when it does not exist yet.'),
        dryRun: z.boolean().default(true),
      },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    run(async ({ grid, layout, ops: list, file, name, dryRun }) => applyOpsToFile(root, { grid, layout, ops: list, file, name, dryRun })),
  );

  server.registerTool(
    'apply_live_ops',
    {
      description:
        'Sends operations to a dev grid running now (connected over the localhost bridge). They show there as a draft the person applies or rejects; nothing is saved until they save the layout.',
      inputSchema: { gridId: z.string().optional().describe('Needed when several grids are connected.'), page, ops },
    },
    run(async ({ gridId, page: on, ops: list }) => {
      if (!bridge) throw new Error('The bridge is off.');
      return bridge.request({ gridId, page: on }, { type: 'ops', ops: list, from: from() });
    }),
  );

  server.registerTool(
    'check_expression',
    {
      description:
        'Parses and type-checks an expression (rule condition, calculated column, alert, saved filter). On a connected dev grid it also counts the rows it holds for, or gives its value; otherwise it checks against the columns given, or only the syntax.',
      inputSchema: {
        expression: z.string(),
        gridId: z.string().optional(),
        page,
        columns: z
          .array(z.object({ id: z.string(), name: z.string(), type: z.enum(['number', 'text', 'boolean', 'date']).optional() }))
          .optional()
          .describe('Columns to check against when no dev grid is connected.'),
      },
    },
    run(async ({ expression, gridId, page: on, columns }) => {
      const g = live(gridId, on);
      if (g && bridge) return { gridId: g.gridId, ...((await bridge.request({ gridId: g.gridId, page: g.href }, { type: 'check', expression })) as object) };
      const cols = (columns ?? []).map((c) => ({ id: c.id, name: c.name, type: c.type ?? 'text' })) as ExprColumn[];
      const r = checkExpr(expression, cols);
      const issues = columns ? r.issues : r.issues.filter((i) => !/column/i.test(i.message));
      return { ok: !issues.length, ...(r.type && { type: r.type }), issues, checked: columns ? 'types and columns' : 'syntax only: connect a dev grid or give columns to check names and types' };
    }),
  );

  server.registerTool(
    'search_options',
    {
      description: 'Searches AG Grid’s grid options (every current one): by words in the name, description or module. options.set in a layout changes one.',
      inputSchema: { query: z.string(), limit: z.number().int().min(1).max(50).default(10) },
    },
    run(async ({ query, limit }) =>
      searchOptions(query)
        .slice(0, limit)
        .map(({ name, kind, description, default: d, initial, note }) => ({
          name,
          kind,
          description: description.slice(0, 200),
          ...(d && { default: d }),
          ...(initial && { readAtCreation: true }),
          ...(note && { note }),
        })),
    ),
  );

  server.registerTool(
    'describe_option',
    { description: 'One AG Grid option: kind, values, default, module, and whether the grid reads it only at creation.', inputSchema: { name: z.string() } },
    run(async ({ name }) => describeOption(name) ?? Promise.reject(new Error(`No option ${name}. search_options finds one by words.`))),
  );

  server.registerTool(
    'get_grid_context',
    {
      description: 'A connected dev grid’s columns (with types), row count, current layout and sample rows.',
      inputSchema: { gridId: z.string().optional(), page, sample: z.number().int().min(0).max(50).default(20) },
    },
    run(async ({ gridId, page: on, sample }) => {
      if (!bridge) throw new Error('The bridge is off.');
      return bridge.request({ gridId, page: on }, { type: 'context', sample });
    }),
  );

  return server;
}

const INSTRUCTIONS = `Grid Studio edits AG Grid layouts: column formats, rules, calculated columns, alerts, saved filters, grid options, theme.
Design time: list_grids, then get_layout, then apply_ops on seed.json or a .gridlayout.json file. apply_ops is a dry run unless dryRun is false: show the person the changes, fix any problems, then write.
Runtime: apply_live_ops sends the same operations to a dev grid running now, as a draft the person applies or rejects in the grid. get_grid_context gives its columns and sample rows.
Conditions and values are Excel-like expressions with columns in brackets ([Notional] >= 1000000 AND [Side] = "SELL"); check_expression checks one. Never send code.
get_schema gives each operation's fields.`;
