import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import { Bridge, originAllowed } from '../src/bridge';
import { createServer } from '../src/server';
import { SEED, workspace } from './helpers';

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

async function connect(root: string, bridge: Bridge | null) {
  const server = createServer({ root, bridge });
  const client = new Client({ name: 'claude-code', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  cleanup.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    const text = r.content[0]!.text;
    if (r.isError) throw new Error(text);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  return { client, call };
}

/** A dev grid on the other end of the bridge: answers as the datagrid's bridge client does. */
async function fakeGrid(port: number, origin = 'http://localhost:5173', href = 'http://localhost:5173/') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin });
  const got: any[] = [];
  await new Promise((ok, fail) => (ws.once('open', ok), ws.once('error', fail)));
  ws.send(
    JSON.stringify({
      type: 'hello',
      gridId: 'orders-blotter',
      title: 'Orders',
      href,
      rowCount: 2000,
      columns: [{ id: 'notional', name: 'Notional', type: 'number' }],
      layout: { schemaVersion: 1, columns: {} },
    }),
  );
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    got.push(msg);
    const result =
      msg.type === 'ops'
        ? { applied: true, changes: msg.ops.length, from: msg.from }
        : msg.type === 'check'
          ? { ok: true, type: 'boolean', matches: 12, rows: 2000 }
          : { rows: [{ notional: 1 }].slice(0, msg.sample) };
    ws.send(JSON.stringify({ type: 'result', id: msg.id, result }));
  });
  cleanup.push(async () => ws.close());
  return got;
}

describe('the bridge', () => {
  it('lets in localhost pages, or the allowlist', () => {
    expect(originAllowed('http://localhost:5173')).toBe(true);
    expect(originAllowed('http://[::1]:5173')).toBe(true);
    expect(originAllowed('https://evil.example')).toBe(false);
    expect(originAllowed(undefined)).toBe(true);
    expect(originAllowed('http://localhost:5173', ['http://app.test:*'])).toBe(false);
    expect(originAllowed('http://app.test:8080', ['http://app.test:*'])).toBe(true);
  });

  it('refuses other pages, and says when the port is taken', async () => {
    const bridge = new Bridge({ port: 0 });
    expect(await bridge.start()).toBe(true);
    cleanup.push(() => bridge.stop());
    await expect(fakeGrid(bridge.port, 'https://evil.example')).rejects.toThrow(/401/);
    const second = new Bridge({ port: bridge.port });
    expect(await second.start()).toBe(false);
    expect(second.error).toMatch(/in use/);
    const status = (await fetch(`http://127.0.0.1:${bridge.port}/status`).then((r) => r.json())) as { grids: unknown[] };
    expect(status).toEqual({ grids: [] });
  });
});

describe('the MCP server', () => {
  it('edits seed.json with a dry run first, as Copilot or Claude would', async () => {
    const w = await workspace({ 'public/seed.json': SEED });
    cleanup.push(w.done);
    const { client, call } = await connect(w.root, null);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(['list_grids', 'get_layout', 'get_schema', 'apply_ops', 'apply_live_ops', 'check_expression', 'search_options', 'describe_option', 'get_grid_context']);

    expect((await call('list_grids')).files).toEqual([expect.objectContaining({ file: 'public/seed.json', grid: 'orders-blotter', defaultLayout: 'desk-default', problems: [] })]);
    expect((await call('get_layout', { grid: 'orders-blotter' })).layout).toMatchObject({ id: 'desk-default' });
    expect(await call('get_schema', { of: 'ops', op: 'rule.add' })).toMatchObject({ properties: { op: { const: 'rule.add' } } });

    await expect(call('get_schema', { of: 'ops', op: 'nope' })).rejects.toThrow(/No operation nope/);
    const pin = [{ op: 'options.set', name: 'rowHeight', value: 30 }];
    const dry = await call('apply_ops', { grid: 'orders-blotter', layout: 'desk-default', ops: pin });
    expect(dry).toMatchObject({ written: false, problems: [], operations: ['Grid option rowHeight: 30'] });
    expect(await readFile(join(w.root, 'public/seed.json'), 'utf8')).toBe(SEED);
    const wrote = await call('apply_ops', { grid: 'orders-blotter', layout: 'desk-default', ops: pin, dryRun: false });
    expect(wrote.written).toBe(true);
    expect(JSON.parse(await readFile(join(w.root, 'public/seed.json'), 'utf8')).grids['orders-blotter'].layouts[0].options).toEqual({ rowHeight: 30 });
  });

  it('checks expressions, and searches grid options', async () => {
    const w = await workspace({});
    cleanup.push(w.done);
    const { call } = await connect(w.root, null);
    expect(await call('check_expression', { expression: '[Notional] >= 1000000 AND' })).toMatchObject({ ok: false });
    expect(await call('check_expression', { expression: '[Notionl] > 1', columns: [{ id: 'notional', name: 'Notional', type: 'number' }] })).toMatchObject({
      ok: false,
      issues: [expect.objectContaining({ fix: expect.objectContaining({ insert: '[Notional]' }) })],
    });
    expect(await call('check_expression', { expression: '[Notional] > 1', columns: [{ id: 'notional', name: 'Notional', type: 'number' }] })).toMatchObject({ ok: true, type: 'boolean' });
    expect((await call('search_options', { query: 'row height' }))[0].name).toBe('rowHeight');
    expect(await call('describe_option', { name: 'rowHeight' })).toMatchObject({ kind: 'number' });
  });

  it('drives a dev grid over the bridge', async () => {
    const w = await workspace({});
    cleanup.push(w.done);
    const bridge = new Bridge({ port: 0 });
    await bridge.start();
    cleanup.push(() => bridge.stop());
    const { call } = await connect(w.root, bridge);
    await expect(call('apply_live_ops', { ops: [{ op: 'options.set', name: 'rowHeight', value: 30 }] })).rejects.toThrow(/No dev grid is connected/);

    const got = await fakeGrid(bridge.port);
    await expect.poll(() => bridge.list().length).toBe(1);
    expect((await call('list_grids')).live).toEqual([{ gridId: 'orders-blotter', title: 'Orders', href: 'http://localhost:5173/', rowCount: 2000 }]);
    expect(await call('apply_live_ops', { ops: [{ op: 'options.set', name: 'rowHeight', value: 30 }] })).toEqual({ applied: true, changes: 1, from: 'claude-code' });
    expect(await call('check_expression', { expression: '[Notional] > 1' })).toEqual({ gridId: 'orders-blotter', ok: true, type: 'boolean', matches: 12, rows: 2000 });
    expect(await call('get_grid_context', { sample: 1 })).toEqual({ rows: [{ notional: 1 }] });
    expect(got.map((m) => m.type)).toEqual(['ops', 'check', 'context']);
    expect((await call('get_layout', { grid: 'orders-blotter', live: true })).layout).toEqual({ schemaVersion: 1, columns: {} });
    const status = (await fetch(`http://127.0.0.1:${bridge.port}/status`).then((r) => r.json())) as { grids: unknown[] };
    expect(status.grids).toEqual([{ gridId: 'orders-blotter', title: 'Orders', href: 'http://localhost:5173/' }]);
  });

  it('never guesses which page or tab a grid is on', async () => {
    const w = await workspace({});
    cleanup.push(w.done);
    const bridge = new Bridge({ port: 0 });
    await bridge.start();
    cleanup.push(() => bridge.stop());
    const { call } = await connect(w.root, bridge);
    const op = { op: 'options.set', name: 'rowHeight', value: 30 };
    const mine = await fakeGrid(bridge.port, 'http://[::1]:5173', 'http://[::1]:5173/');
    const theirs = await fakeGrid(bridge.port);
    await expect.poll(() => bridge.list().length).toBe(2);
    await expect(call('apply_live_ops', { gridId: 'orders-blotter', ops: [op] })).rejects.toThrow(/open on several pages: say which \(page\)/);
    expect(await call('apply_live_ops', { gridId: 'orders-blotter', page: 'http://[::1]:5173/', ops: [op] })).toMatchObject({ applied: true });
    expect([mine.length, theirs.length]).toEqual([1, 0]);
    // A second tab of the same page: no page tells them apart.
    await fakeGrid(bridge.port);
    await expect.poll(() => bridge.list().length).toBe(3);
    await expect(call('apply_live_ops', { page: 'http://localhost:5173/', ops: [op] })).rejects.toThrow(/open in 2 tabs of http:\/\/localhost:5173\/: close the others/);
    expect(theirs).toEqual([]);
  });
});
