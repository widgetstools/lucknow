import { describe, expect, it } from 'vitest';

import { checkProposal, emptyLayout, isRemoval, parseOp, removals } from '../src';

const columns = [
  { id: 'notional', name: 'Notional', type: 'number' as const },
  { id: 'side', name: 'Side', type: 'text' as const },
];

describe('checkProposal', () => {
  it('explains good operations and the changes they make', () => {
    const r = checkProposal(
      emptyLayout(),
      [{ op: 'rule.add', rule: { id: 'big', name: 'Large sells', target: 'row', when: '[Notional] >= 1000000 AND [Side] = "SELL"', style: { background: '#3a1414' } } }],
      columns,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.changes.join()).toMatch(/Large sells/);
  });

  it('refuses a bad shape, an unknown column and a wrong type, with where', () => {
    expect(checkProposal(emptyLayout(), [{ op: 'rule.add', rule: { id: 'x' } }], columns)).toMatchObject({
      ok: false,
      problems: expect.arrayContaining([expect.stringMatching(/^ops\[0\]\.rule\.name/)]),
    });
    const unknown = checkProposal(emptyLayout(), [{ op: 'rule.add', rule: { id: 'x', name: 'X', target: 'row', when: '[Notionl] > 1', style: {} } }], columns);
    expect(unknown).toMatchObject({ ok: false, problems: [expect.stringMatching(/rule X: .*\[Notional\]/)] });
    const typed = checkProposal(emptyLayout(), [{ op: 'calc.add', id: 'c', name: 'Half', expression: '[Side] / 2' }], columns);
    expect(typed.ok).toBe(false);
  });

  it('lets calculated columns be named by later expressions', () => {
    const ops = [
      { op: 'calc.add', id: 'm', name: 'Millions', expression: '[Notional] / 1000000' },
      { op: 'rule.add', rule: { id: 'r', name: 'Big', target: 'row', when: '[Millions] > 1', style: {} } },
    ];
    expect(checkProposal(emptyLayout(), ops, columns).ok).toBe(true);
  });

  it('marks removals', () => {
    expect(isRemoval(parseOp({ op: 'rule.remove', id: 'r' }))).toBe(true);
    expect(isRemoval(parseOp({ op: 'options.set', name: 'rowHeight', value: 30 }))).toBe(false);
    // Setting a column's format to nothing removes it, whatever the operation is called.
    const priced = { ...emptyLayout(), columns: { price: { format: { decimals: 2 } } } };
    const ops = [parseOp({ op: 'format.update', columns: ['qty'], patch: { bold: true } }), parseOp({ op: 'format.set', columns: ['price'], format: null })];
    expect(removals(priced, ops)).toEqual([false, true]);
  });
});
