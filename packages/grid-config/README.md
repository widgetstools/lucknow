# @widgetstools/grid-config

Grid Studio's layout model, with no React and no DOM:

- **Layout**: every customization of one grid as plain JSON (`Layout`). Immutable: an operation
  returns a new layout that shares every unchanged part, so "did column X change?" is an identity
  check (`changedColumns`).
- **Operations**: typed changes to a layout, each with a zod schema (checks input from files, MCP or
  the assistant, and exports JSON Schema), a pure `apply`, and `explain` in plain words.
  Format operations: `format.update`, `format.updateHeader`, `format.clearHeader`, `format.set`,
  `format.clearAll`. Column operations: `header.update` (label, tooltip, icon, header parts),
  `cells.setParts` (change arrow, value, data bar, badge), `column.set`, `column.reset`.
  Column groups (`groups` in a layout; a column belongs to one group at most): `group.create`,
  `group.rename`, `group.style`, `group.setChildren`, `group.setCollapsible` (which columns hide
  while the group is closed; one always stays), `group.setKeepTogether`, `group.remove`.
- **LayoutController**: the saved layout, the working draft, and undo/redo with a label per step.

```ts
import { LayoutController } from '@widgetstools/grid-config';

const layout = new LayoutController({ columnName: (id) => names[id] });
layout.subscribe((change) => refresh(change.columns));
layout.apply({ op: 'format.update', columns: ['price', 'qty'], patch: { bold: true, decimals: 2 } });
layout.undoLabel; // "Price and Qty: bold, 2 decimals"
layout.undo();
```

Saved layouts build on the same model:

- **`state`** in a layout keeps AG Grid's column arrangement (`LAYOUT_STATE_KEYS`: order, widths,
  pinning, visibility, groups, sort, filters, row grouping, pivot, aggregation); `pickLayoutState`
  takes those keys from `api.getState()` as plain JSON.
- **`seed.json`**: `parseSeed` checks it; global layouts go through the layout schema too.
- **Layout files**: `makeLayoutFile`, `parseLayoutFile`, `layoutFileName`, `freeName`.
- **`diffLayouts(a, b)`**: the change list history and import show ("Price cells: aligned left →
  aligned right", "Sort").
- The controller adds `replace()` (restore a version as one undo step), `load(saved, draft)` and
  `markSaved(layout)`.

Shared by every format editor: `formatNumber` (style, decimals, separators, K/M/B scale,
parentheses, prefix and suffix) and the presets (`TEMPLATES`, `TEXT_COLORS`, `FILL_COLORS`,
`BORDERS`, `FONT_SIZES`, `NUMBER_STYLES`).

Colors end up in a stylesheet, so the schema refuses anything that could load a resource or break out
of a rule (`url(`, `image-set(`, `attr(`, `;`, `{`).

`npm test`, `npm run typecheck`, `npm run build` (from this folder, or with `-w @widgetstools/grid-config`).
