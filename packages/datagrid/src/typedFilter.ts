import type { ColDef, IFloatingFilterComp, IFloatingFilterParams } from 'ag-grid-community';
import { filterModelText, parseFilterText, type FilterKind } from '@widgetstools/grid-config';

const DEBOUNCE_MS = 300;

/** The typed filter a column gets: on columns using AG Grid's Number or Date filter. */
export function typedFilterKind(def: ColDef): FilterKind | undefined {
  return def.filter === 'agNumberColumnFilter' ? 'number' : def.filter === 'agDateColumnFilter' ? 'date' : undefined;
}

/**
 * A floating filter that reads what you type: `>100`, `100..150`, `1.5k` for numbers; `Q1 2025`,
 * `Mar 2025`, `last 6 months`, `>2025-01-01` for dates. It sets the column's own Number or Date
 * filter, so the filter menu, the filter model and saved layouts all see the same filter. Text it
 * can't read is marked and leaves the filter as it was. Enter applies at once, Escape clears.
 */
export class TypedFloatingFilter implements IFloatingFilterComp {
  private gui = document.createElement('div');
  private input = document.createElement('input');
  private params!: IFloatingFilterParams;
  private kind: FilterKind = 'number';
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The model this box set last, so it keeps the words typed for it. */
  private applied = 'null';

  init(params: IFloatingFilterParams) {
    this.params = params;
    const def = params.column.getColDef();
    this.kind = typedFilterKind(def) ?? 'number';
    this.gui.className = 'wt-dg-typed-filter';
    this.input.type = 'text';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', `${params.api.getDisplayNameForColumn(params.column, 'header') ?? params.column.getColId()} filter`);
    this.input.placeholder = this.kind === 'number' ? '>100, 100..150' : 'Q1 2025, last 6 months';
    this.input.addEventListener('input', this.onInput);
    this.input.addEventListener('keydown', this.onKey);
    this.gui.append(this.input);
  }

  getGui() {
    return this.gui;
  }

  private onInput = () => {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.apply(), DEBOUNCE_MS);
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      clearTimeout(this.timer);
      this.apply();
    } else if (e.key === 'Escape' && this.input.value) {
      e.stopPropagation();
      this.input.value = '';
      this.apply();
    }
  };

  private apply() {
    const r = parseFilterText(this.input.value, this.kind);
    if ('error' in r) {
      this.input.setAttribute('aria-invalid', 'true');
      this.input.title = r.error;
      return;
    }
    this.input.removeAttribute('aria-invalid');
    this.input.title = '';
    const json = JSON.stringify(r.model);
    if (json === this.applied) return;
    this.applied = json;
    const { api, column } = this.params;
    void api.setColumnFilterModel(column, r.model).then(() => !api.isDestroyed() && api.onFilterChanged());
  }

  onParentModelChanged(model: unknown) {
    if (JSON.stringify(model ?? null) === this.applied) return;
    // Set elsewhere (the filter menu, a layout, the API): show it in short form when there is one.
    this.applied = JSON.stringify(model ?? null);
    const text = filterModelText(model as never);
    this.input.value = text ?? '';
    this.input.placeholder = text === undefined ? 'Custom filter' : this.kind === 'number' ? '>100, 100..150' : 'Q1 2025, last 6 months';
    this.input.removeAttribute('aria-invalid');
  }

  destroy() {
    clearTimeout(this.timer);
    this.input.removeEventListener('input', this.onInput);
    this.input.removeEventListener('keydown', this.onKey);
  }
}
