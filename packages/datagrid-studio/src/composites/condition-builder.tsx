import type { ExprColumn, ExprType } from '@widgetstools/grid-config';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group';

/** One line of a condition: a column, a test and a value. */
export interface Clause {
  column: string;
  test: string;
  value: string;
}

type Test = { label: string; write: (c: string, v: string) => string; noValue?: true };

const quote = (v: string) => `"${v.replace(/"/g, '""')}"`;
const num = (v: string) => (v.trim() && Number.isFinite(Number(v.replace(/,/g, ''))) ? v.replace(/,/g, '').trim() : undefined);
const day = (v: string) => {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim());
  return m ? `DATE(${+m[1]!}, ${+m[2]!}, ${+m[3]!})` : undefined;
};
const list = (v: string) =>
  v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const BLANK: Record<string, Test> = {
  blank: { label: 'is blank', write: (c) => `ISBLANK(${c})`, noValue: true },
  notBlank: { label: 'is not blank', write: (c) => `NOT ISBLANK(${c})`, noValue: true },
};

const compare = (lit: (v: string) => string | undefined): Record<string, Test> =>
  Object.fromEntries(
    (
      [
        ['=', 'is'],
        ['<>', 'is not'],
        ['>', 'more than'],
        ['>=', 'at least'],
        ['<', 'less than'],
        ['<=', 'at most'],
      ] as const
    ).map(([op, label]) => [op, { label, write: (c: string, v: string) => (lit(v) ? `${c} ${op} ${lit(v)}` : '') }]),
  );

/** The tests a column of each type offers, and how each writes its expression. */
const TESTS: Record<'number' | 'text' | 'boolean' | 'date', Record<string, Test>> = {
  number: {
    ...compare(num),
    between: {
      label: 'between',
      write: (c, v) => {
        const [a, b] = v.split(/\s*(?:\.\.|and|-)\s*/i).map(num);
        return a && b ? `${c} BETWEEN ${a} AND ${b}` : '';
      },
    },
    ...BLANK,
  },
  text: {
    '=': { label: 'is', write: (c, v) => `${c} = ${quote(v)}` },
    '<>': { label: 'is not', write: (c, v) => `${c} <> ${quote(v)}` },
    in: { label: 'is one of', write: (c, v) => (list(v).length ? `${c} IN (${list(v).map(quote).join(', ')})` : '') },
    notIn: { label: 'is none of', write: (c, v) => (list(v).length ? `${c} NOT IN (${list(v).map(quote).join(', ')})` : '') },
    contains: { label: 'contains', write: (c, v) => `CONTAINS(${c}, ${quote(v)})` },
    starts: { label: 'starts with', write: (c, v) => `LEFT(LOWER(${c}), ${v.length}) = ${quote(v.toLowerCase())}` },
    ...BLANK,
  },
  boolean: {
    true: { label: 'is true', write: (c) => `${c} = TRUE`, noValue: true },
    false: { label: 'is false', write: (c) => `${c} = FALSE`, noValue: true },
  },
  date: {
    '=': { label: 'on', write: (c, v) => (day(v) ? `${c} = ${day(v)}` : '') },
    '<': { label: 'before', write: (c, v) => (day(v) ? `${c} < ${day(v)}` : '') },
    '>': { label: 'after', write: (c, v) => (day(v) ? `${c} > ${day(v)}` : '') },
    within: { label: 'in the last (days)', write: (c, v) => (num(v) ? `${c} >= TODAY() - ${num(v)}` : '') },
    ...BLANK,
  },
};

const kindOf = (t: ExprType | undefined): keyof typeof TESTS => (t === 'number' || t === 'boolean' || t === 'date' ? t : 'text');
const testsFor = (columns: readonly ExprColumn[], id: string) => TESTS[kindOf(columns.find((c) => c.id === id)?.type)];

/** The expression the clauses write, joined by AND or OR; `''` until every clause is complete. */
export function writeCondition(columns: readonly ExprColumn[], clauses: readonly Clause[], join: 'AND' | 'OR'): string {
  const parts = clauses.map((cl) => {
    const col = columns.find((c) => c.id === cl.column);
    const test = col && testsFor(columns, cl.column)[cl.test];
    if (!col || !test || (!test.noValue && !cl.value.trim())) return '';
    return test.write(`[${col.name}]`, cl.value.trim());
  });
  if (!parts.length || parts.some((p) => !p)) return '';
  return parts.length === 1 ? parts[0]! : parts.map((p) => (/ (AND|OR) /.test(p) ? `(${p})` : p)).join(` ${join} `);
}

/**
 * Makes a condition without typing an expression: pick a column, a test that suits its type (is,
 * more than, is one of, contains, before, in the last days…) and a value, line by line, all or
 * any. What it writes goes to the expression editor, which checks it and counts its rows.
 */
export function ConditionBuilder({ columns, onChange }: { columns: readonly ExprColumn[]; onChange: (src: string) => void }) {
  const first = columns[0]?.id ?? '';
  const blank = (column = first): Clause => ({ column, test: Object.keys(testsFor(columns, column))[0]!, value: '' });
  const [clauses, setClauses] = useState<Clause[]>(() => [blank()]);
  const [join, setJoin] = useState<'AND' | 'OR'>('AND');
  const update = (next: Clause[], j = join) => {
    setClauses(next);
    const src = writeCondition(columns, next, j);
    if (src) onChange(src);
  };
  const set = (i: number, patch: Partial<Clause>) => update(clauses.map((c, k) => (k === i ? { ...c, ...patch } : c)));

  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label="Condition builder">
      {clauses.length > 1 && (
        <ToggleGroup type="single" aria-label="Match" value={join} onValueChange={(v) => v && (setJoin(v as 'AND' | 'OR'), update(clauses, v as 'AND' | 'OR'))} className="self-start">
          <ToggleGroupItem value="AND">All of these</ToggleGroupItem>
          <ToggleGroupItem value="OR">Any of these</ToggleGroupItem>
        </ToggleGroup>
      )}
      {clauses.map((cl, i) => {
        const tests = testsFor(columns, cl.column);
        const test = tests[cl.test];
        const kind = kindOf(columns.find((c) => c.id === cl.column)?.type);
        return (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_24px] items-center gap-1.5">
            <Select value={cl.column} onValueChange={(column) => set(i, blank(column))}>
              <SelectTrigger aria-label={`Column ${i + 1}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {columns.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={cl.test} onValueChange={(t) => set(i, { test: t })}>
              <SelectTrigger aria-label={`Test ${i + 1}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(tests).map(([k, t]) => (
                  <SelectItem key={k} value={k}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {test?.noValue ? (
              <span />
            ) : (
              <Input
                aria-label={`Value ${i + 1}`}
                className="h-7 text-xs"
                placeholder={
                  cl.test === 'in' || cl.test === 'notIn'
                    ? 'NEW, FILLED'
                    : cl.test === 'between'
                      ? '100..150'
                      : kind === 'date' && cl.test !== 'within'
                        ? '2025-03-31'
                        : kind === 'number'
                          ? '1000'
                          : 'Value'
                }
                value={cl.value}
                onChange={(e) => set(i, { value: e.target.value })}
              />
            )}
            <Button variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={clauses.length === 1} onClick={() => update(clauses.filter((_, k) => k !== i))}>
              <X />
            </Button>
          </div>
        );
      })}
      <Button variant="ghost" size="sm" className="self-start" onClick={() => update([...clauses, blank()])}>
        <Plus /> Add a line
      </Button>
    </div>
  );
}
