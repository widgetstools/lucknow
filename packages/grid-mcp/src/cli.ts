#!/usr/bin/env node
/**
 * grid-mcp: Grid Studio's MCP server over stdio, for Claude Code, Claude Desktop and VS Code.
 *
 *   claude mcp add grid-studio -- npx @widgetstools/grid-mcp
 *   grid-mcp [--root <folder>] [--port <n>] [--no-bridge]
 *   grid-mcp schema [seed|layouts|ops] > x.schema.json   (JSON Schema of seed.json, .gridlayout.json or operations)
 *
 * The root (default: the current folder) is the only place it reads and writes files. The bridge
 * for dev grids listens on 127.0.0.1 (port 7457, or GRID_MCP_PORT); GRID_MCP_ORIGINS lists the pages
 * allowed to connect (default: any localhost page).
 */
import { resolve } from 'node:path';

import { layoutFileJsonSchema, opsJsonSchema, seedJsonSchema } from '@widgetstools/grid-config';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { Bridge, BRIDGE_PORT } from './bridge.js';
import { createServer } from './server.js';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args[0] === 'schema') {
  const of = { seed: seedJsonSchema, layouts: layoutFileJsonSchema, ops: opsJsonSchema }[args[1] ?? 'seed'];
  if (!of) {
    console.error('grid-mcp schema: seed, layouts or ops');
    process.exit(2);
  }
  process.stdout.write(`${JSON.stringify(of(), null, 2)}\n`);
} else {
  const root = resolve(flag('--root') ?? process.cwd());
  const origins = process.env.GRID_MCP_ORIGINS?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const bridge = args.includes('--no-bridge') ? null : new Bridge({ port: Number(flag('--port') ?? process.env.GRID_MCP_PORT ?? BRIDGE_PORT), ...(origins && { origins }) });
  // Logs go to stderr: stdout is the MCP channel.
  if (bridge && !(await bridge.start())) console.error(`grid-mcp: ${bridge.error}`);
  await createServer({ root, bridge }).connect(new StdioServerTransport());
  console.error(`grid-mcp: serving ${root}${bridge?.error ? '' : bridge ? `; dev grids connect to ws://127.0.0.1:${bridge.port}` : ''}`);
  const stop = () => void bridge?.stop().finally(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.stdin.on('close', stop);
}
