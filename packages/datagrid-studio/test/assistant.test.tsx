import { LayoutController, type AssistantEvent, type Proposal } from '@widgetstools/grid-config';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AssistantPanel, CommandPalette } from '../src';

afterEach(cleanup);

const proposal: Proposal = {
  id: 'p1',
  summary: 'Make big sells stand out',
  ops: [
    { op: 'rule.add', rule: { id: 'big', name: 'Big sells', target: 'row', when: '[Notional] >= 1000000', style: { background: '#3a1414' } } },
    { op: 'header.update', columns: ['notional'], patch: { label: 'Notional (M)' } },
  ],
  operations: ['Rule “Big sells” added', 'Notional header: label “Notional (M)”'],
  confirm: false,
};
const removal: Proposal = { id: 'p2', summary: 'Remove it', ops: [{ op: 'rule.remove', id: 'big' }], operations: ['Rule “Big sells” deleted'], confirm: true };

function setup(answers: Proposal[]) {
  const controller = new LayoutController();
  const asked: string[] = [];
  render(
    <AssistantPanel
      controller={controller}
      title="Orders"
      layoutName="Trader view"
      heldBack={['Account']}
      sample={50}
      ask={async ({ prompt }, onEvent: (e: AssistantEvent) => void) => {
        asked.push(prompt);
        const p = answers.shift();
        if (p) onEvent({ type: 'proposal', proposal: p });
        onEvent({ type: 'done', history: [] });
      }}
      count={() => ({ matches: 3, rows: 10 })}
      explainRow={() => null}
      starters={['Show Notional in millions']}
      onClose={() => {}}
    />,
  );
  const say = async (words: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: words } });
    await act(async () => fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' }));
  };
  return { controller, asked, say };
}

describe('Assistant panel', () => {
  it('previews a proposal as one undo step, leaves out what is unticked, and discards without a trace', async () => {
    const { controller, say } = setup([proposal]);
    expect(screen.getByText(/Account is held back/)).toBeTruthy();
    await say('make big sells stand out');
    expect(screen.getByText('2 of 2 previewing')).toBeTruthy();
    expect(controller.layout.rules).toHaveLength(1);
    expect(controller.undoLabel).toBe('Assistant: Make big sells stand out');

    fireEvent.click(screen.getByRole('checkbox', { name: /Notional header/ }));
    expect(screen.getByText('1 of 2 previewing')).toBeTruthy();
    expect(controller.layout.columns.notional).toBeUndefined();
    expect(controller.layout.rules).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(controller.layout.rules).toBeUndefined();
    expect(controller.canUndo).toBe(false);
    expect(controller.dirty).toBe(false);
  });

  it('applies what is ticked, and asks again before a removal', async () => {
    const { controller, say } = setup([proposal, removal]);
    await say('make big sells stand out');
    fireEvent.click(screen.getByRole('button', { name: 'Apply 2 changes' }));
    expect(screen.getByText('Applied')).toBeTruthy();
    expect(controller.layout.columns.notional?.header?.label).toBe('Notional (M)');

    await say('remove the rule');
    fireEvent.click(screen.getByRole('button', { name: 'Apply 1 change' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(controller.layout.rules ?? []).toHaveLength(0);
  });
});

it('offers to ask the assistant from the command palette', async () => {
  const asked: string[] = [];
  render(
    <CommandPalette
      controller={new LayoutController()}
      columns={[]}
      actions={[]}
      onOpen={() => {}}
      panels={{ rules: false, alerts: false, options: false }}
      onClose={() => {}}
      onAsk={(q) => asked.push(q)}
    />,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Search actions' }), { target: { value: 'bold price header ' } });
  const ask = screen.getAllByRole('option').at(-1)!;
  expect(ask.textContent).toMatch(/^Ask the assistant: “bold price header”/);
  fireEvent.click(ask);
  await vi.waitFor(() => expect(asked).toEqual(['bold price header']));
});
