/**
 * Runs the evaluation set against the real model and scores the first proposal of each request.
 * It costs money: every case is one or more Messages API calls.
 *
 *   npm run eval -w @widgetstools/grid-assistant                      # every case
 *   npm run eval -w @widgetstools/grid-assistant -- --only=rule-big,bold-price --model=claude-sonnet-5-5
 *
 * Credentials come from the environment: `ant auth login`, or ANTHROPIC_API_KEY. Writes each run to
 * eval/results/, and exits 1 when fewer than 90% are right, so CI can run it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { applyOp, type AssistantEvent, type Proposal } from '@widgetstools/grid-config';

import { createAssistant } from '../src/index.ts';
import { CASES } from './cases.ts';
import { context } from './fixture.ts';

const { values: args } = parseArgs({
  options: {
    only: { type: 'string' },
    limit: { type: 'string' },
    model: { type: 'string' },
    effort: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
    target: { type: 'string', default: '0.9' },
  },
});

const only = args.only?.split(',');
const cases = CASES.filter((c) => !only || only.includes(c.id)).slice(0, args.limit ? Number(args.limit) : undefined);
if (!cases.length) {
  console.error(`No cases match. Ids: ${CASES.map((c) => c.id).join(', ')}`);
  process.exit(2);
}
const assistant = createAssistant({ model: args.model, effort: args.effort as never });

interface Result {
  id: string;
  prompt: string;
  ok: boolean;
  why?: string;
  operations?: string[];
  text: string;
  ms: number;
}

async function runCase(c: (typeof CASES)[number]): Promise<Result> {
  const started = Date.now();
  let text = '';
  let proposal: Proposal | undefined;
  const errors: string[] = [];
  const stop = new AbortController();
  const onEvent = (e: AssistantEvent) => {
    if (e.type === 'text') text += e.text;
    else if (e.type === 'error') errors.push(e.message);
    else if (e.type === 'proposal' && !proposal) {
      // Only the first proposal is scored: stop there.
      proposal = e.proposal;
      stop.abort();
    }
  };
  try {
    await assistant.run({ prompt: c.prompt, context }, onEvent, stop.signal);
  } catch (err) {
    if (!stop.signal.aborted) errors.push(String((err as Error).message ?? err));
  }
  const layout = proposal ? proposal.ops.reduce(applyOp, context.layout) : context.layout;
  const why = errors.length && !proposal ? `Error: ${errors.join('; ')}` : c.check({ proposal, layout, text });
  return { id: c.id, prompt: c.prompt, ok: !why, ...(why && { why }), ...(proposal && { operations: proposal.operations }), text, ms: Date.now() - started };
}

const results: Result[] = [];
let next = 0;
const workers = Array.from({ length: Math.max(1, Number(args.concurrency)) }, async () => {
  while (next < cases.length) {
    const c = cases[next++]!;
    const r = await runCase(c);
    results.push(r);
    console.log(`${r.ok ? '✓' : '✗'} ${r.id.padEnd(22)} ${r.ok ? '' : r.why}`);
  }
});
await Promise.all(workers);

const right = results.filter((r) => r.ok).length;
const score = results.length ? right / results.length : 0;
console.log(`\n${right} of ${results.length} right on the first proposal: ${(score * 100).toFixed(1)}% (target ${Number(args.target) * 100}%)`);

const dir = new URL('./results/', import.meta.url);
mkdirSync(dir, { recursive: true });
const file = new URL(`${new Date().toISOString().replace(/[:.]/g, '-')}.json`, dir);
const order = new Map(cases.map((c, i) => [c.id, i]));
writeFileSync(file, JSON.stringify({ model: args.model ?? 'claude-opus-5-5', effort: args.effort ?? 'medium', score, results: results.sort((a, b) => order.get(a.id)! - order.get(b.id)!) }, null, 2));
console.log(`Results: ${file.pathname}`);
process.exit(score >= Number(args.target) ? 0 : 1);
