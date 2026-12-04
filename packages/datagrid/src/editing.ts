import type { ColDef, EditableCallbackParams, IErrorValidationParams } from 'ag-grid-community';
import type { CompiledExpr, EditingSettings, EditorSettings } from '@widgetstools/grid-config';

import type { ExpressionRuntime } from './expressions';

/** The column definition keys editing manages. */
export type EditingPatch = Partial<Pick<ColDef, 'editable' | 'cellEditor' | 'cellEditorParams'>>;

/** A warning check that let a value through, for the grid to show once the value is in. */
export interface EditWarning {
  colId: string;
  row: unknown;
  messages: string[];
}

const EDITORS: Record<EditorSettings['type'], string> = {
  text: 'agTextCellEditor',
  number: 'agNumberCellEditor',
  date: 'agDateStringCellEditor',
  select: 'agSelectCellEditor',
  checkbox: 'agCheckboxCellEditor',
};

/** The row as it would be with the new value, for checks that read the edited column. */
export function withValue<T>(row: T, def: ColDef, colId: string, value: unknown): T {
  const path = (def.field ?? colId).split('.');
  const out: Record<string, unknown> = { ...(row as object) };
  let at = out;
  path.forEach((key, i) => {
    if (i === path.length - 1) at[key] = value;
    else at = at[key] = { ...(at[key] as object) };
  });
  return out as T;
}

/**
 * A column's editing settings as column definition values: who can edit (only while the grid's
 * editing is on, `defaultColDef.editable`), the editor with its limits or choices, and checks that
 * block a bad value (the editor stays open with the message) or warn once it is in. Expressions
 * compile against the grid's current columns and aggregates, again whenever those change.
 */
export class EditingDefs<TData = any> {
  /** Per column: the settings and own values the patch was made from, so it keeps its identity. */
  private made = new Map<string, { editing: EditingSettings; own: EditingPatch; def: ColDef; patch: EditingPatch }>();
  private warned: EditWarning | null = null;
  /** Per column: what a new value must pass, for edits that skip the editor (bulk edits, keys). */
  private rules = new Map<string, { checks: { action: string; message: string; expr: () => CompiledExpr | null }[]; min?: number; max?: number }>();

  constructor(
    private readonly runtime: ExpressionRuntime<TData>,
    private readonly onWarn: (w: EditWarning) => void,
  ) {}

  /** A compiled expression, made again when the runtime's columns or aggregates change. */
  private compiled(src: string): () => CompiledExpr | null {
    let version = -1;
    let expr: CompiledExpr | null = null;
    return () => {
      if (version !== this.runtime.version) {
        version = this.runtime.version;
        const r = this.runtime.check(src);
        expr = r.ok ? r.expr : null;
      }
      return expr;
    };
  }

  patch(colId: string, editing: EditingSettings | undefined, own: EditingPatch, def: ColDef): EditingPatch {
    if (!editing) {
      this.rules.delete(colId);
      return {};
    }
    const hit = this.made.get(colId);
    if (
      hit &&
      hit.editing === editing &&
      hit.own.editable === own.editable &&
      hit.own.cellEditor === own.cellEditor &&
      hit.own.cellEditorParams === own.cellEditorParams &&
      hit.def.cellDataType === def.cellDataType
    )
      return hit.patch;
    const patch: EditingPatch = {};

    if (editing.editable !== undefined) {
      const on = (p: EditableCallbackParams) => p.api.getGridOption('defaultColDef')?.editable === true;
      if (editing.editable === false) patch.editable = false;
      else if (editing.editable === true) patch.editable = on;
      else {
        const when = this.compiled(editing.editable);
        patch.editable = (p) => on(p) && !!p.data && when()?.run(p.data) === true;
      }
    }

    const editor = editing.editor;
    const checks = (editing.checks ?? []).map((c) => ({ ...c, expr: this.compiled(c.when) }));
    this.rules.set(colId, { checks, ...(editor?.type === 'number' && { min: editor.min, max: editor.max }) });
    if (editor) patch.cellEditor = editor.type === 'date' && def.cellDataType === 'date' ? 'agDateCellEditor' : EDITORS[editor.type];
    if (editor || checks.length) {
      const params: Record<string, unknown> = { ...(typeof own.cellEditorParams === 'object' ? own.cellEditorParams : {}) };
      if (editor?.type === 'number') Object.assign(params, { min: editor.min, max: editor.max, step: editor.step });
      if (editor?.type === 'select') params.values = editor.values ?? [];
      if (editor?.type === 'text' && editor.maxLength) params.maxLength = editor.maxLength;
      if (checks.length) {
        params.getValidationErrors = ({ value, internalErrors, cellEditorParams: p }: IErrorValidationParams<TData>) => {
          const errors = [...(internalErrors ?? [])];
          const warnings: string[] = [];
          if (p.data) {
            const row = withValue(p.data, p.colDef, colId, value);
            for (const c of checks) {
              if (c.expr()?.run(row) !== true) continue;
              (c.action === 'block' ? errors : warnings).push(c.message);
            }
          }
          this.warned = !errors.length && warnings.length ? { colId, row: p.data, messages: warnings } : null;
          return errors.length ? errors : null;
        };
      }
      patch.cellEditorParams = params;
    }
    this.made.set(colId, { editing, own: { ...own }, def, patch });
    return patch;
  }

  /** Why a value can't go in without the editor: the editor's limits and the column's blocking checks. */
  refusal(colId: string, def: ColDef, row: TData, value: unknown): string | undefined {
    const r = this.rules.get(colId);
    if (!r) return undefined;
    if (typeof value === 'number' && r.min !== undefined && value < r.min) return `below ${r.min}`;
    if (typeof value === 'number' && r.max !== undefined && value > r.max) return `above ${r.max}`;
    const next = withValue(row, def, colId, value);
    return r.checks.find((c) => c.action === 'block' && c.expr()?.run(next) === true)?.message;
  }

  /** After a value is in: shows the warnings its checks raised. */
  committed(colId: string, row: unknown) {
    const w = this.warned;
    this.warned = null;
    if (w && w.colId === colId && w.row === row) this.onWarn(w);
  }
}
