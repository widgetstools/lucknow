import type Anthropic from '@anthropic-ai/sdk';
import { emptyLayout, type AssistantContext, type AssistantEvent } from '@widgetstools/grid-config';
import { describe, expect, it } from 'vitest';

import { createAssistant, TOOLS } from '../src';

const context: AssistantContext = {
  gridId: 'orders',
  title: 'Orders',
  rowCount: 2,
  columns: [
    { id: 'notional', name: 'Notional', type: 'number', stats: { min: 100, max: 5_000_000, mean: 400_000 } },
    {
      id: 'side',
      name: 'Side',
      type: 'text',
      stats: {
        top: [
          ['BUY', 1],
          ['SELL', 1],
        ],
      },
    },
  ],
  layout: emptyLayout(),
  rows: [
    { notional: 100, side: 'BUY' },
    { notional: 5_000_000, side: 'SELL' },
  ],
  heldBack: ['Account'],
};

type Turn = { text?: string; calls?: { name: string; input: unknown }[]; stop?: string };

/** A client that answers each model turn from a script, and keeps the requests it got. */
function fakeClient(script: Turn[]) {
  const requests: any[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: any) {
          requests.push(structuredClone(params));
          const turn = script[requests.length - 1] ?? { text: 'Done.' };
          const content = [
            ...(turn.text ? [{ type: 'text', text: turn.text }] : []),
            ...(turn.calls ?? []).map((c, i) => ({ type: 'tool_use', id: `t${requests.length}-${i}`, name: c.name, input: c.input })),
          ];
          let onText: (t: string) => void = () => {};
          return {
            on: (_: 'text', fn: (t: string) => void) => (onText = fn),
            finalMessage: async () => {
              if (turn.text) onText(turn.text);
              return { content, stop_reason: turn.stop ?? (turn.calls ? 'tool_use' : 'end_turn') };
            },
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, requests };
}

const bigSells = { id: 'large-sells', name: 'Large sells', target: 'row', when: '[Notional] >= 1000000 AND [Side] = "SELL"', style: { background: '#3a1414' } };

describe('the assistant', () => {
  it('sends bad proposals back to the model, and streams the good one', async () => {
    const { client, requests } = fakeClient([
      {
        text: 'Big means at least 1,000,000. ',
        calls: [{ name: 'propose_changes', input: { summary: 'Mark large sells', ops: [{ op: 'rule.add', rule: { ...bigSells, when: '[Notionl] >= 1000000' } }] } }],
      },
      { calls: [{ name: 'propose_changes', input: { summary: 'Mark large sells', ops: [{ op: 'rule.add', rule: bigSells }] } }] },
      { text: 'Previewing now.' },
    ]);
    const events: AssistantEvent[] = [];
    await createAssistant({ client }).run({ prompt: 'make big sells stand out', context }, (e) => events.push(e));

    expect(
      events
        .filter((e) => e.type === 'text')
        .map((e) => (e as { text: string }).text)
        .join(''),
    ).toBe('Big means at least 1,000,000. Previewing now.');
    const proposals = events.filter((e) => e.type === 'proposal');
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ proposal: { summary: 'Mark large sells', operations: ['Rule “Large sells” added'], confirm: false } });
    // The first proposal came back as an error naming the column it meant.
    const firstResult = requests[1].messages.at(-1).content[0];
    expect(firstResult).toMatchObject({ type: 'tool_result', is_error: true });
    expect(firstResult.content).toMatch(/\[Notional\]/);

    // One request: cached system prompt and tools, fallbacks on, the grid before the person's words.
    expect(requests[0]).toMatchObject({ model: 'claude-opus-5-5', cache_control: { type: 'ephemeral' }, fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] });
    expect(requests[0].tools.every((t: { eager_input_streaming?: boolean }) => t.eager_input_streaming)).toBe(true);
    expect(requests[0].messages[0].content[0].text).toMatch(/^<grid>[\s\S]*"heldBack":\["Account"\][\s\S]*<sample_rows count="2"/);
    expect(requests[0].messages[0].content[1].text).toBe('make big sells stand out');

    // The history comes back whole, for the next request.
    const done = events.at(-1) as Extract<AssistantEvent, { type: 'done' }>;
    expect(done.type).toBe('done');
    expect((done.history as { role: string }[]).map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  });

  it('asks again before removals, refuses a malformed tool input, and stops on a refusal', async () => {
    const withRule = { ...context, layout: { ...emptyLayout(), rules: [bigSells as never] } };
    const { client } = fakeClient([
      { calls: [{ name: 'propose_changes', input: { summary: 42 } }] },
      { calls: [{ name: 'propose_changes', input: { summary: 'Remove it', ops: [{ op: 'rule.remove', id: 'large-sells' }] } }] },
      { stop: 'refusal' },
    ]);
    const events: AssistantEvent[] = [];
    await createAssistant({ client }).run({ prompt: 'remove the large sells rule', context: withRule }, (e) => events.push(e));
    expect(events.find((e) => e.type === 'proposal')).toMatchObject({ proposal: { confirm: true } });
    expect(events).toContainEqual({ type: 'error', message: 'The assistant declined this request.' });
  });

  it('continues a conversation, and answers over HTTP as newline-separated JSON', async () => {
    const { client, requests } = fakeClient([{ text: 'It marks sells of at least 1M.' }]);
    const history = [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 'check_expression', input: { expression: '1' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] },
    ];
    const response = await createAssistant({ client }).handle(new Request('http://x/', { method: 'POST', body: JSON.stringify({ prompt: 'what does it do?', context, history }) }));
    expect(response.headers.get('content-type')).toMatch(/ndjson/);
    const lines = (await response.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(lines[0]).toEqual({ type: 'text', text: 'It marks sells of at least 1M.' });
    // The new words join the waiting tool results, so turns still alternate.
    expect(requests[0].messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(requests[0].messages[2].content.map((b: { type: string }) => b.type)).toEqual(['tool_result', 'text', 'text']);
    expect((await createAssistant({ client }).handle(new Request('http://x/', { method: 'POST', body: '{}' }))).status).toBe(400);
  });

  it('offers the MCP server’s tools, minus files, plus propose_changes', () => {
    expect(TOOLS.map((t) => t.name)).toEqual(['get_schema', 'check_expression', 'search_options', 'describe_option', 'propose_changes']);
  });
});
