import { applyOp, checkProposal, type Op, type Proposal } from '@widgetstools/grid-config';
import { describe, expect, it } from 'vitest';

import { CASES } from '../eval/cases';
import { context } from '../eval/fixture';

/** Grades ops as the runner does, after the same check the endpoint runs. */
function grade(id: string, ops: Op[] | null, text = '') {
  const c = CASES.find((x) => x.id === id)!;
  if (!ops) return c.check({ layout: context.layout, text });
  const checked = checkProposal(context.layout, ops, context.columns);
  if (!checked.ok) throw new Error(checked.problems.join('\n'));
  const proposal: Proposal = { id: 'p', summary: id, ops: checked.ops, operations: checked.operations, confirm: checked.ops.some((op) => /remove|clear|reset/.test(op.op)) };
  return c.check({ proposal, layout: checked.ops.reduce(applyOp, context.layout), text });
}

const rule = (when: string, extra: object = {}): Op[] => [{ op: 'rule.add', rule: { id: 'r1', name: 'R', target: 'row', when, style: { background: '#332200' }, ...extra } } as Op];

describe('the evaluation set', () => {
  it('has about 150 requests with unique ids', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(150);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  });

  it('passes only the questions when nothing is proposed', () => {
    const passing = CASES.filter((c) => !c.check({ layout: context.layout, text: 'Big fill, Open orders, REJECTED, Account, AAPL, 400' })).map((c) => c.id);
    expect(passing.every((id) => id.startsWith('ask-'))).toBe(true);
    expect(passing.length).toBe(CASES.filter((c) => c.id.startsWith('ask-')).length);
  });

  it('tells a right proposal from a wrong one', () => {
    expect(grade('bold-price', [{ op: 'format.update', columns: ['price'], patch: { bold: true } } as Op])).toBeUndefined();
    expect(grade('bold-price', [{ op: 'format.update', columns: ['price', 'qty'], patch: { bold: true } } as Op])).toMatch(/Also changed qty/);
    expect(grade('rule-big', rule('[Notional] > 1000000'))).toBeUndefined();
    expect(grade('rule-big', rule('[Notional] > 100000'))).toMatch(/rows wrong/);
    expect(grade('rule-big-sells', rule('AND([Notional] >= 2000000, [Side] = "SELL")'))).toBeUndefined();
    expect(grade('cell-price', rule('[Price] < 100', { target: 'cells', columns: ['price'] }))).toBeUndefined();
    expect(grade('cell-price', rule('[Price] < 100'))).toMatch(/targets row/);
    expect(grade('calc-value', [{ op: 'calc.add', id: 'value', name: 'Value', expression: '[Qty] * [Price]' } as Op])).toBeUndefined();
    expect(grade('calc-big', [{ op: 'calc.add', id: 'big', name: 'Big', expression: 'IF([Notional] > 1000000, "Yes", "No")' } as Op])).toBeUndefined();
    expect(grade('calc-bps', [{ op: 'calc.add', id: 'bps', name: 'P&L (bps)', expression: '[P&L] / [Notional]' } as Op])).toBeDefined();
    expect(
      grade('calc-bps', [{ op: 'calc.add', id: 'bps', name: 'P&L (bps)', expression: '[P&L] / [Notional]' } as Op, { op: 'format.update', columns: ['bps'], patch: { numberStyle: 'bps' } } as Op]),
    ).toBeUndefined();
    expect(grade('eur-notional', null, 'Relabel, or convert at which rate?')).toBeUndefined();
    expect(grade('view-sells', [{ op: 'view.save', view: { id: 'sells', name: 'Sells', when: '[Side] = "SELL"' } } as Op])).toBeUndefined();
    expect(grade('remove-rule', [{ op: 'rule.remove', id: 'rejected' } as Op])).toBeUndefined();
    expect(grade('rename-qty', [{ op: 'header.update', columns: ['qty'], patch: { label: 'Quantity' } } as Op])).toBeUndefined();
    expect(grade('ask-rows', null, 'There are 400 rows.')).toBeUndefined();
    expect(grade('ask-rows', [{ op: 'format.update', columns: ['price'], patch: { bold: true } } as Op])).toMatch(/Proposed/);
  });
});
