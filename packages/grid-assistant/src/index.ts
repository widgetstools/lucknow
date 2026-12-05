/**
 * Grid Studio's assistant endpoint. The app mounts it on its own server, so the API key never
 * reaches the browser; the grid posts the request and its context, and reads back a stream of
 * events (newline-separated JSON): text as it is written, what the assistant is doing, proposals
 * (checked before they are sent), and the conversation to send back next time.
 *
 *   const assistant = createAssistant();                // credentials from the environment
 *   app.post('/api/grid-assistant', toNodeHandler(assistant));
 *
 * Who may call it, and how often, is the app's to decide: put it behind the app's own sign-in.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

import Anthropic from '@anthropic-ai/sdk';
import type { AssistantEvent, AssistantRequest } from '@widgetstools/grid-config';

import { contextBlock, SYSTEM } from './prompt.ts';
import { runTool, TOOLS } from './tools.ts';

export { SYSTEM, contextBlock } from './prompt.ts';
export { TOOLS, runTool } from './tools.ts';

export interface AssistantOptions {
  /** Defaults to a client with credentials from the environment (`ANTHROPIC_API_KEY`, or `ant auth login`). */
  client?: Anthropic;
  /** Default `claude-opus-5-5`. */
  model?: string;
  /** How hard it thinks. Default `medium`: most requests are a few operations. */
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Model turns per request before it stops (tool calls included). Default 8. */
  maxTurns?: number;
  /** Largest request body, in bytes. Default 2 MB. */
  maxBody?: number;
}

type Message = Anthropic.Beta.BetaMessageParam;

export interface Assistant {
  /** Runs one request, calling `emit` with each event as it happens. */
  run(request: AssistantRequest, emit: (e: AssistantEvent) => void, signal?: AbortSignal): Promise<void>;
  /** A fetch-style handler: POST a JSON `AssistantRequest`, read newline-separated `AssistantEvent`s. */
  handle(request: Request): Promise<Response>;
  maxBody: number;
}

export function createAssistant(options: AssistantOptions = {}): Assistant {
  const client = options.client ?? new Anthropic();
  const model = options.model ?? 'claude-opus-5-5';
  const maxTurns = options.maxTurns ?? 8;
  const maxBody = options.maxBody ?? 2_000_000;

  async function run(req: AssistantRequest, emit: (e: AssistantEvent) => void, signal?: AbortSignal) {
    const history = (Array.isArray(req.history) ? req.history : []) as Message[];
    const ask: Anthropic.Beta.BetaTextBlockParam[] = [
      { type: 'text', text: contextBlock(req.context) },
      { type: 'text', text: req.prompt },
    ];
    // The last turn may end with tool results the model has not answered (it stopped at a proposal):
    // the new request joins that user turn, so turns still alternate.
    const last = history.at(-1);
    const messages: Message[] =
      last?.role === 'user' && Array.isArray(last.content) ? [...history.slice(0, -1), { role: 'user', content: [...last.content, ...ask] }] : [...history, { role: 'user', content: ask }];

    let retries = 0;
    for (let turn = 0; turn < maxTurns; turn++) {
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 64_000,
          system: SYSTEM,
          tools: TOOLS,
          messages,
          output_config: { effort: options.effort ?? 'medium' },
          // Caches the system prompt, tools and the conversation so far, for the next turn.
          cache_control: { type: 'ephemeral' },
          // A request a safety classifier declines is run again on a fallback model, in the same call.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { signal },
      );
      stream.on('text', (text) => emit({ type: 'text', text }));
      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await stream.finalMessage();
        retries = 0;
      } catch (err) {
        // A tool input that could not be parsed at all, or a dropped connection: the turn is run
        // again (twice at most). API errors (auth, rate limits) go to the grid as they are.
        if (err instanceof Anthropic.APIError || signal?.aborted || retries++ >= 2) throw err;
        turn--;
        continue;
      }

      if (message.stop_reason === 'refusal') {
        emit({ type: 'error', message: 'The assistant declined this request.' });
        break;
      }
      const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (message.stop_reason === 'max_tokens' && calls.length) {
        emit({ type: 'error', message: 'The answer was cut short. Ask for fewer changes at once.' });
        break;
      }
      messages.push({ role: 'assistant', content: message.content });
      if (message.stop_reason === 'pause_turn') continue;
      if (!calls.length) break;

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const call of calls) {
        const out = runTool(call.name, call.input, req.context);
        if (out.status) emit({ type: 'status', text: out.status });
        if (out.proposal) emit({ type: 'proposal', proposal: out.proposal });
        results.push({ type: 'tool_result', tool_use_id: call.id, content: out.content, ...(out.isError && { is_error: true }) });
      }
      messages.push({ role: 'user', content: results });
      if (turn === maxTurns - 1) emit({ type: 'error', message: 'The assistant took too many steps and stopped. Try a smaller request.' });
    }
    emit({ type: 'done', history: messages });
  }

  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('POST a request.', { status: 405 });
    const text = await request.text();
    if (text.length > maxBody) return new Response('The request is too large.', { status: 413 });
    let body: AssistantRequest;
    try {
      body = JSON.parse(text);
      if (typeof body.prompt !== 'string' || !body.prompt.trim() || typeof body.context !== 'object' || !body.context) throw new Error();
    } catch {
      return new Response('Send JSON: { prompt, context, history? }.', { status: 400 });
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        const emit = (e: AssistantEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
        try {
          await run(body, emit, request.signal);
        } catch (err) {
          emit({ type: 'error', message: errorMessage(err) });
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
  }

  return { run, handle, maxBody };
}

/** What the grid shows when the request fails: plain words, no key or account details. */
function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'The assistant isn’t set up: the server has no valid API key.';
  if (err instanceof Anthropic.RateLimitError) return 'The assistant is busy. Try again in a minute.';
  if (err instanceof Anthropic.APIError) return `The assistant failed (${err.status ?? 'no answer'}). Try again.`;
  if ((err as Error)?.name === 'AbortError') return 'Stopped.';
  return 'The assistant failed. Try again.';
}

/** The handler for Node servers (Express, Connect, Vite's dev server): `(req, res)`. */
export function toNodeHandler(assistant: Assistant) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > assistant.maxBody) return void res.writeHead(413).end('The request is too large.');
      chunks.push(chunk as Buffer);
    }
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    const response = await assistant.handle(new Request('http://localhost/', { method: req.method, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined, signal: abort.signal }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return void res.end();
    for await (const chunk of response.body) res.write(chunk);
    res.end();
  };
}
