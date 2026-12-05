/**
 * The assistant's tools: the MCP server's (minus file access, plus `propose_changes`), run here on
 * the server against the context the grid sent. Each tool's input is checked with its zod schema
 * before it runs: tool inputs stream as they are made, so the API does not check them.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { checkExpr, checkProposal, expressionColumns, OPERATIONS, removals, opsJsonSchema, type AssistantContext, type Proposal } from '@widgetstools/grid-config';
import { describeOption, searchOptions } from '@widgetstools/grid-config/options';
import { z } from 'zod';

const OP_NAMES = OPERATIONS.map((d) => d.type).join(', ');

const inputs = {
  get_schema: z.object({ ops: z.array(z.string()).min(1).max(10).describe('Operation names, e.g. ["rule.add", "format.update"].') }),
  check_expression: z.object({ expression: z.string().min(1).max(2000) }),
  search_options: z.object({ query: z.string().min(1).max(200) }),
  describe_option: z.object({ name: z.string().min(1).max(100) }),
  propose_changes: z.object({
    summary: z.string().min(1).max(300).describe('One short sentence on what the changes do, in the person’s words.'),
    ops: z.array(z.record(z.string(), z.unknown())).min(1).max(40).describe(`Operations, each {"op": name, ...}. Names: ${OP_NAMES}.`),
  }),
};
export type ToolName = keyof typeof inputs;

const DESCRIPTIONS: Record<ToolName, string> = {
  get_schema: 'JSON Schema of the operations you will use: their fields and allowed values. Call it before proposing an operation you have not used in this conversation.',
  check_expression: 'Parses and type-checks an expression against this grid’s columns (calculated ones included). Returns its type, or what is wrong.',
  search_options: 'Searches AG Grid’s grid options by words in the name or description. options.set changes one.',
  describe_option: 'One AG Grid option: kind, values, default, and whether the grid reads it only at creation.',
  propose_changes:
    'Proposes changes to the grid’s layout. They are checked first: if something is wrong you get the problems back and can fix them. Once accepted they preview in the grid at once, and the person applies or discards them there. Propose once per request, with every change it needs.',
};

/** The tool definitions, in a fixed order so the request prefix stays cacheable. */
export const TOOLS: Anthropic.Beta.BetaTool[] = (Object.keys(inputs) as ToolName[]).map((name) => {
  const { $schema: _s, ...schema } = z.toJSONSchema(inputs[name]) as Record<string, unknown>;
  return { name, description: DESCRIPTIONS[name], input_schema: schema as Anthropic.Beta.BetaTool.InputSchema, eager_input_streaming: true };
});

export type ToolOutcome = { content: string; isError?: boolean; proposal?: Proposal; status?: string };

let nextProposal = 0;

/** Runs one tool call. Never throws: a problem is an error result the model can act on. */
export function runTool(name: string, input: unknown, ctx: AssistantContext): ToolOutcome {
  if (!(name in inputs)) return { content: `No tool ${name}.`, isError: true };
  const parsed = inputs[name as ToolName].safeParse(input);
  // A tool input cut short or malformed while streaming: sent back so the model can try again.
  if (!parsed.success) return { content: JSON.stringify({ INVALID_JSON: JSON.stringify(input), problems: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }), isError: true };
  const columns = expressionColumns(ctx.layout, ctx.columns);
  const args = parsed.data as Record<string, any>;
  switch (name as ToolName) {
    case 'get_schema': {
      const all = opsJsonSchema() as { oneOf?: { properties?: { op?: { const?: string } } }[]; anyOf?: { properties?: { op?: { const?: string } } }[] };
      const list = all.oneOf ?? all.anyOf ?? [];
      const found = (args.ops as string[]).map((op) => list.find((s) => s.properties?.op?.const === op) ?? `No operation ${op}.`);
      return { content: JSON.stringify(found), status: `Reading ${(args.ops as string[]).join(', ')}` };
    }
    case 'check_expression': {
      const r = checkExpr(args.expression, columns);
      return {
        content: JSON.stringify(r.issues.length ? { ok: false, issues: r.issues.map((i) => ({ message: i.message, ...(i.fix && { fix: i.fix.insert }) })) } : { ok: true, type: r.type }),
        status: 'Checking an expression',
      };
    }
    case 'search_options':
      return {
        content: JSON.stringify(
          searchOptions(args.query)
            .slice(0, 8)
            .map(({ name: n, kind, description }) => ({ name: n, kind, description: description.slice(0, 160) })),
        ),
        status: 'Looking through grid options',
      };
    case 'describe_option': {
      const o = describeOption(args.name);
      return o ? { content: JSON.stringify(o) } : { content: `No option ${args.name}; search_options finds one by words.`, isError: true };
    }
    case 'propose_changes': {
      const r = checkProposal(ctx.layout, args.ops, columns);
      if (!r.ok) return { content: `Not shown: fix these and propose again.\n${r.problems.join('\n')}`, isError: true, status: 'Fixing a proposal' };
      if (!r.changes.length) return { content: 'Not shown: these operations change nothing in the layout as it is.', isError: true };
      const proposal: Proposal = { id: `p${++nextProposal}`, summary: args.summary, ops: r.ops, operations: r.operations, confirm: removals(ctx.layout, r.ops).includes(true) };
      return { content: `Previewing in the grid: ${r.changes.join('; ')}. The person applies or discards it there.`, proposal };
    }
  }
}
