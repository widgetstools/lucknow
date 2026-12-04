import { autocompletion, closeBrackets, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { EditorState, RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { FUNCTIONS, tokenize, type ExprColumn, type ExprIssue, type ExprType } from '@widgetstools/grid-config';
import { useEffect, useRef } from 'react';

import { cn } from '../lib/utils';

/** What the editor needs to check an expression: the grid's own compiler, so they never disagree. */
export type ExprCheck = { ok: true; expr: { type: ExprType; columns?: readonly string[] } } | { ok: false; issues: ExprIssue[] };

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'LIKE', 'TRUE', 'FALSE', 'BOOK', 'VISIBLE']);

/** Colors from the same tokens the engine parses with. */
function highlight(doc: string): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const tokens = tokenize(doc);
  tokens.forEach((t, i) => {
    let cls = '';
    if (t.t === 'num') cls = 'num';
    else if (t.t === 'str') cls = 'str';
    else if (t.t === 'col') cls = 'col';
    else if (t.t === 'ident') cls = tokens[i + 1]?.t === '(' ? 'fn' : KEYWORDS.has(t.v.toUpperCase()) ? 'kw' : 'col';
    else if (t.t === 'op') cls = 'op';
    if (cls && t.to > t.from) b.add(t.from, t.to, Decoration.mark({ class: `cm-x-${cls}` }));
  });
  return b.finish();
}

const highlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = highlight(view.state.doc.toString());
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = highlight(u.state.doc.toString());
    }
  },
  { decorations: (v) => v.decorations },
);

function completions(columns: () => readonly ExprColumn[]) {
  return (ctx: CompletionContext) => {
    // Inside [ … ]: column names.
    const col = ctx.matchBefore(/\[@?[^\]]*/);
    if (col) {
      const at = col.text.startsWith('[@') ? 2 : 1;
      const close = ctx.state.sliceDoc(ctx.pos, ctx.pos + 1) === ']';
      return {
        from: col.from + at,
        to: close ? ctx.pos + 1 : ctx.pos,
        options: columns().map((c): Completion => ({ label: c.name, apply: `${c.name}]`, type: 'variable', detail: c.type && c.type !== 'any' ? c.type : undefined })),
        validFor: /^[^\]]*$/,
      };
    }
    const word = ctx.matchBefore(/[A-Za-z_][\w.]*/);
    if (!word || (word.from === word.to && !ctx.explicit)) return null;
    return {
      from: word.from,
      options: [
        ...FUNCTIONS.map((f): Completion => ({
          label: f.name,
          // SUM() with the cursor between the brackets.
          apply: (view, _c, from, to) => view.dispatch({ changes: { from, to, insert: `${f.name}()` }, selection: { anchor: from + f.name.length + 1 } }),
          type: 'function',
          detail: f.family.toLowerCase(),
          info: () => {
            const el = document.createElement('div');
            el.className = 'cm-x-info';
            el.innerHTML = '<code></code><p></p>';
            el.querySelector('code')!.textContent = f.signature;
            el.querySelector('p')!.textContent = f.doc;
            return el;
          },
        })),
        ...[...KEYWORDS].map((k): Completion => ({ label: k, type: 'keyword' })),
      ],
      validFor: /^[\w.]*$/,
    };
  };
}

function lint(check: () => (src: string) => ExprCheck) {
  return linter(
    (view): Diagnostic[] => {
      const src = view.state.doc.toString();
      if (!src.trim()) return [];
      const r = check()(src);
      if (r.ok) return [];
      const len = src.length;
      return r.issues.map((i) => ({
        from: Math.min(i.from, len),
        to: Math.min(Math.max(i.to, i.from), len),
        severity: 'error',
        message: i.message,
        actions: i.fix && [
          {
            name: i.fix.label,
            apply: (v, from, to) => v.dispatch({ changes: { from, to, insert: i.fix!.insert } }),
          },
        ],
      }));
    },
    { delay: 200 },
  );
}

const theme = EditorView.theme({
  '&': { fontSize: '12px', backgroundColor: 'transparent', color: 'var(--foreground)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { fontFamily: 'var(--font-mono, ui-monospace, monospace)', padding: '6px 0', caretColor: 'var(--foreground)' },
  '.cm-line': { padding: '0 8px' },
  '.cm-placeholder': { color: 'var(--muted-foreground)' },
  '.cm-gutters': { display: 'none' },
  '.cm-x-num': { color: 'var(--info, var(--primary-text))' },
  '.cm-x-str': { color: 'var(--positive)' },
  '.cm-x-col': { color: 'var(--primary-text)' },
  '.cm-x-fn': { color: 'var(--foreground)', fontWeight: '600' },
  '.cm-x-kw': { color: 'var(--warning)' },
  '.cm-x-op': { color: 'var(--muted-foreground)' },
  '.cm-tooltip': { border: '1px solid var(--border)', backgroundColor: 'var(--popover)', color: 'var(--popover-foreground)', borderRadius: 'var(--radius)', fontSize: '12px' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', maxHeight: '14em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '2px 8px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--accent-foreground)' },
  '.cm-completionDetail': { color: 'var(--muted-foreground)', fontStyle: 'normal', marginLeft: '8px' },
  '.cm-completionInfo': { padding: '6px 8px', maxWidth: '260px', border: '1px solid var(--border)', backgroundColor: 'var(--popover)', borderRadius: 'var(--radius)' },
  '.cm-x-info code': { fontSize: '11px' },
  '.cm-x-info p': { margin: '4px 0 0', color: 'var(--muted-foreground)' },
  '.cm-diagnostic': { padding: '4px 8px', borderLeft: '3px solid var(--destructive)' },
  '.cm-diagnosticAction': { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground)', borderRadius: 'var(--radius)', padding: '1px 6px', marginLeft: '8px' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--destructive)', textUnderlineOffset: '3px' },
});

/**
 * The one editor for every expression: rule conditions and calculated columns. CodeMirror 6, with
 * the engine's own tokenizer for colors and its compiler for errors (each with the fix it knows),
 * columns after `[`, and functions with their signature as you type. ⌘Enter commits.
 */
export function ExpressionEditor({
  value,
  onChange,
  onSubmit,
  check,
  columns,
  label,
  placeholder,
  className,
}: {
  value: string;
  onChange: (src: string) => void;
  onSubmit?: () => void;
  check: (src: string) => ExprCheck;
  columns: () => readonly ExprColumn[];
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The latest props, read by the extensions, which are made once.
  const latest = useRef({ onChange, onSubmit, check, columns });
  latest.current = { onChange, onSubmit, check, columns };

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          closeBrackets(),
          keymap.of([{ key: 'Mod-Enter', run: () => (latest.current.onSubmit?.(), true) }, ...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', spellcheck: 'false' }),
          placeholderExt(placeholder ?? 'Type [ for columns, or a function name'),
          highlighter,
          autocompletion({
            override: [completions(() => latest.current.columns())],
            icons: false,
            // The signature under the list: the sheet leaves no room beside it.
            positionInfo: () => ({ style: 'top: 100%; left: 0; right: 0; margin-top: 2px; max-width: none', class: 'cm-x-below' }),
          }),
          lint(() => latest.current.check),
          lintGutter(),
          theme,
          EditorView.updateListener.of((u) => u.docChanged && latest.current.onChange(u.state.doc.toString())),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A value from outside (undo, another rule) replaces the text.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} className={cn('min-h-14 rounded-[var(--radius)] border border-input focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40', className)} />;
}

const TYPE_LABEL: Record<ExprType, string> = { number: 'Number', text: 'Text', boolean: 'True or false', date: 'Date', any: 'Any value' };

/** The line under an editor: the result type, or the first mistake. */
export function ExprStatus({ result, children }: { result: ExprCheck | undefined; children?: React.ReactNode }) {
  if (!result) return null;
  return (
    <p className="m-0 flex items-center gap-2 text-xs" role="status">
      <span className={cn('size-1.5 shrink-0 rounded-full', result.ok ? 'bg-positive' : 'bg-destructive')} aria-hidden />
      {result.ok ? <span>{TYPE_LABEL[result.expr.type]}</span> : <span className="text-destructive">{result.issues[0]?.message}</span>}
      {result.ok && children && <span className="text-muted-foreground">{children}</span>}
    </p>
  );
}
