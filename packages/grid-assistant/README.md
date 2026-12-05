# @widgetstools/grid-assistant

Grid Studio's assistant endpoint. People ask a grid for changes in words ("show Notional in
millions", "make big sells stand out"); Claude answers with a set of Grid Studio operations, the
grid previews them, and the person applies or discards them. The app mounts the endpoint on its
own server, so the API key never reaches the browser.

```ts
import { createAssistant, toNodeHandler } from '@widgetstools/grid-assistant';

const assistant = createAssistant(); // credentials from the environment
app.post('/api/grid-assistant', requireSignIn, toNodeHandler(assistant)); // Express, Connect, Vite
```

For fetch-style servers (Hono, Next.js route handlers, Bun, Deno), use `assistant.handle(request)`,
which returns a `Response`. Who may call it, and how often, is the app's to decide: put it behind
the app's own sign-in. The grid side is the `assistant` prop of `@widgetstools/datagrid`.

Credentials: `ant auth login` on a developer's machine, or `ANTHROPIC_API_KEY` on a server.

## Options

| Option | Default | |
|---|---|---|
| `client` | `new Anthropic()` | An Anthropic SDK client, e.g. with a key or base URL of the app's own. |
| `model` | `claude-opus-5-5` | Any Claude model id. |
| `effort` | `medium` | How hard it thinks: `low`, `medium`, `high`, `xhigh`, `max`. |
| `maxTurns` | `8` | Model turns per request, tool calls included, before it stops. |
| `maxBody` | 2 MB | Largest request body. |

## What it does with a request

The grid posts `{ prompt, context, history }`: the person's words; the grid's columns with a
summary of their values, its layout and 50 sample rows (columns the app holds back are left out
before they leave the browser); and the conversation so far. The answer is newline-separated JSON
events: `text` as it is written, `status` ("Checking an expression"), `proposal`, `error`, and
`done` with the conversation to send back next time.

The model has the MCP server's tools, minus files: `get_schema` (the shape of operations),
`check_expression` (does it parse, name real columns, have the right type), `search_options` and
`describe_option` (AG Grid's options), and `propose_changes`. A proposal is checked before anyone
sees it, with the same `checkProposal` the grid uses: each operation's shape, then every expression
it adds or changes against the grid's columns. One that fails goes back to the model with what is
wrong ("Unknown column [Notionl]; did you mean [Notional]?"), and it tries again. A proposal that
removes or clears something is marked so the grid asks again before applying it.

Requests use streaming, adaptive thinking, prompt caching (the system prompt, tools and the
conversation so far), and server-side fallbacks: a request a safety classifier declines is run
again on a fallback model in the same call. A refusal comes back as an `error` event. Errors reach
the grid in plain words, without key or account details.

## Evaluation

`eval/` holds 166 requests a trader makes of an order blotter (`eval/fixture.ts`: a rule, an alert
and a saved filter already in the layout, Account held back), each with a check of the first
proposal. Checks look at the layout the proposal makes, not the exact operations, so any correct
way passes; conditions and calculated columns are run against all 400 rows of the fixture and must
pick the same rows, or give the same values, as the request means. Questions and requests about the
held-back column must get an answer and no proposal; removals must ask again.

```bash
npm run eval -w @widgetstools/grid-assistant
npm run eval -w @widgetstools/grid-assistant -- --only=rule-big,calc-value --model=claude-sonnet-5-5 --concurrency=8
```

It calls the real model for every case, so it costs money. It needs grid-config built
(`npm run build -w @widgetstools/grid-config`), prints each case and the score, writes the run to
`eval/results/`, and exits 1 below 90% right on the first proposal (`--target` changes that), so
CI can run it. `npm test` checks the graders themselves, without calling the model.

## Develop

`npm test`, `npm run typecheck`, `npm run build` (from this folder, or with
`-w @widgetstools/grid-assistant`).
