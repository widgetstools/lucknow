# @widgetstools/grid-config

Grid Studio's layout model, with no React and no DOM:

- **Layout**: every customization of one grid as plain JSON (`Layout`). Immutable: an operation
  returns a new layout that shares every unchanged part, so "did column X change?" is an identity
  check (`changedColumns`).
- **Operations**: typed changes to a layout, each with a zod schema (checks input from files, MCP or
  the assistant, and exports JSON Schema), a pure `apply`, and `explain` in plain words.
  Format operations: `format.update`, `format.updateHeader`, `format.clearHeader`, `format.set`,
  `format.clearAll`. A format writes numbers by style (number, currency in any ISO code, accounting,
  percent, basis points, scientific, bond 32nds to the half, quarter or eighth, duration in seconds)
  or by an Excel format code (`code`: numbers in sections with color tags, or dates and times such
  as `dd-mmm-yyyy hh:mm`); `formatValue`, `formatCode` and `excelFormat` (the code for an Excel file)
  do the writing. Templates (`templates` in a layout; the nine built-in ones need no entry):
  `template.save` (adds or updates), `template.remove` (takes it off every column),
  `format.addTemplate`, `format.removeTemplate`. A column stacks templates under its own format;
  `resolveFormat` merges them in order, and a changed template repaints every column using it. Column operations: `header.update` (label, tooltip, icon, header parts),
  `cells.setParts` (change arrow, value, value as a pill, data bar, badge, heat map, sparkline; the
  value or a pill is always there), `cells.update` (flash on change or up/down by direction, a color
  per pill value, and the column a data bar measures against), `column.set`, `column.reset`.
  Column groups (`groups` in a layout; a column belongs to one group at most): `group.create`,
  `group.rename`, `group.style`, `group.setChildren`, `group.setShow` (a column shows always, only
  while the group is open, or only while it is closed; some column shows in each state),
  `group.setKeepTogether`, `group.remove`.
  Bulk edits (`edit` in a layout): `edit.update` (how many cells a change may touch before it shows
  its preview and asks, default 50; k/M/B shorthand), `edit.saveKey` (adds or replaces an edit key:
  `+`, `-` or a letter, an operation set/add/subtract/multiply/divide, an amount, columns, a `when`
  expression), `edit.removeKey`. `parseAmount('1.5k')` reads an amount as typed; `applyEdit(op,
  current, value)` gives what a cell becomes without float noise (101.2 × 1.01 = 102.212), or why it
  can't (not a number, divide by zero); `describeEdit` writes `× 1.01`.
  Calculated columns (`calculated`, by id): `calc.add` (name, expression, after a column),
  `calc.update`, `calc.remove`. Rules (`rules`, checked top to bottom): `rule.add`, `rule.update`
  (name, target cells/row/header, columns, condition, style, stop, flash when a row starts to match,
  a corner mark color, and for cells rules a number format over the column's own: style, decimals,
  separators, scale, negatives, prefix and suffix), `rule.remove`, `rule.reorder`, `rule.toggle`.
  A rule's target (`RULE_TARGETS`) is cells, row, header, `exclude` (leave the rows out while it
  holds) or `delete` (remove rows as they come to match).
  Saved filters (`views`, at most 50: a name, a condition, a pill color): `view.save` (adds, or
  replaces the one with that id) and `view.remove`. `parseFilterText(text, 'number' | 'date')` reads
  typed filter text (`>100`, `100..150`, `5k`, `Q1 2025`, `last 7 days`) as an AG Grid filter model,
  or says why it can't; `filterModelText` writes a model back; `filterModelExpression(model, name)`
  turns a column's filter model into a condition (dates are skipped and listed).
  Linked grids (`link`): `link.set` follows the row picked in another grid (its `gridId`, lines of
  this grid's column = that grid's column, and every row or none before one is picked), or stops
  (null). Alert toasts (`alertLimit`, 1–50, default `ALERT_TOAST_LIMIT` = 5 every
  `ALERT_TOAST_WINDOW_MS`): `alert.limit` sets it, or resets it (null).
  Theme (`theme`): `theme.update` sets density (compact or comfortable) and grid colors (tick up and
  down, change flash, hover, selection, range, alternate and pinned rows, header, grid lines), each
  with a light and a dark value; `null` resets one.
  Editing (`editing` in a column): `editing.setEditable` (never, always, or a condition for the rows
  that can be edited), `editing.setEditor` (text with a length limit, number with lowest, highest and
  step, date, a list of choices, checkbox), `editing.addCheck`, `editing.updateCheck`,
  `editing.removeCheck`. A check's condition describes a bad value, read as the row would be after
  the edit; `block` refuses it, `warn` lets it in and says so.
  Alerts (`alerts`, at most 200): `alert.add`, `alert.update` (name, scope, condition, severity,
  message, flash, quiet period), `alert.remove`, `alert.toggle`. A row alert fires for a row when its
  condition turns true; a book alert reads aggregates only. Messages fill in `{Symbol}` and
  `{PCT_CHANGE([Price]):+0.0%}`.
  Grid options (`options`, by name): `options.set` and `options.reset` (several names). Each value is
  checked against the option's kind: true or false, a number, text, one of its values, JSON for
  objects and lists, and an expression for `getRowHeight` (a number of pixels). Options that take a
  function or a component (`getRowId`, renderers) are set in code; `rowData`, `columnDefs` and the
  others the app or the layout owns are refused.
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
- **`seed.json`**: `parseSeed` checks it; a global layout carries anything a layout can (rules,
  theme, options, …), checked by the layout schema, and `seedLayout` turns it into a layout.
- **Layout files**: `makeLayoutFile`, `parseLayoutFile`, `layoutFileName`, `freeName`.
- **JSON Schema** for editors and MCP clients: `seedJsonSchema()` (`seed.json`),
  `layoutFileJsonSchema()` (`.gridlayout.json`), `layoutJsonSchema()` and `opsJsonSchema()` (every
  operation). Each comes from the same zod schemas that check the files, so an editor flags what
  `parseSeed` would refuse.
- **`diffLayouts(a, b)`**: the change list history and import show ("Price cells: aligned left →
  aligned right", "Sort").
- The controller adds `replace()` (restore a version as one undo step; with `amend`, a preview
  that changes that step in place and leaves none when it is taken back), `load(saved, draft)` and
  `markSaved(layout)`.
- **The assistant's wire format**, shared by `@widgetstools/grid-assistant` and the grid:
  `AssistantContext` (columns with statistics, layout, sample rows, what is held back),
  `AssistantRequest`, the `AssistantEvent` stream, `Proposal` and `RowExplanation`.
  `checkProposal(layout, ops, columns)` checks each operation's shape, applies them, and checks the
  expressions they add or change against the columns, calculated ones included
  (`expressionColumns`); `isRemoval(op)` says when Apply asks again.
- **Migrations**: every layout carries the `schemaVersion` it was saved with. `parseLayout` and
  `parseLayoutFile` run `migrateLayout` first, which takes an older layout up one version at a time
  through `MIGRATIONS` (none yet: version 1 is the first). A layout from a newer version throws
  `LayoutVersionError` rather than being read in part and saved over; the grid then opens the saved
  version, or the next layout, and warns.

  When the schema changes: raise `LAYOUT_SCHEMA_VERSION`, add a step keyed by the version it starts
  from, and add a test with a layout saved at the old version. A step works on plain JSON and must
  not throw for anything the old schema allowed.

  ```ts
  export const MIGRATIONS = {
    // Version 1 to 2: `header.label` became `header.text`.
    1: (layout) => ({ ...layout, columns: mapValues(layout.columns, renameHeaderLabel) }),
  };
  ```

Shared by every format editor: `formatNumber` (style, decimals, separators, K/M/B scale,
parentheses, prefix and suffix) and the presets (`TEMPLATES`, `TEXT_COLORS`, `FILL_COLORS`,
`BORDERS`, `FONT_SIZES`, `NUMBER_STYLES`).

Colors end up in a stylesheet, so the schema refuses anything that could load a resource or break out
of a rule (`url(`, `image-set(`, `attr(`, `;`, `{`).

### The options catalogue

`OPTION_KINDS` (in the main entry) says, for each current AG Grid option, its kind, whether the grid
only reads it at creation, and its values; `optionKind(name)` and `optionIssue(name, value)` read
it. The `@widgetstools/grid-config/options` entry adds what a person needs to find one:
`OPTION_CATALOGUE` (name, kind, description, default, AG Grid module, and a note for the ones set
in code), `describeOption`, `searchOptions(query)` (every word in the name, description or module;
exact names, then the most used, first) and `MOST_USED`.

Both are generated from AG Grid's own declarations (`gridOptions.d.ts` and the types it uses) by
`npm run gen:options`: 337 current options for 36.2.0 (deprecated ones are left out), 90 of them read
only at creation. Run it again after updating AG Grid.

`npm test`, `npm run typecheck`, `npm run build` (from this folder, or with `-w @widgetstools/grid-config`).

## Expressions

One Excel-like language for rule conditions and calculated columns, in `src/expr`, with no eval:

```ts
import { compileExpr, AggregateEngine } from '@widgetstools/grid-config';

const aggregates = new AggregateEngine({ id: (r) => r.id, value: (c, r) => r[c] });
const share = compileExpr('[Notional] / SUM([Notional])', { columns, aggregates });
if (share.ok) share.run(row); // a number, or an ExprError (#DIV/0!, #VALUE!, #N/A, #NUM!)
aggregates.apply({ update: changedRows }); // the keys of the aggregates that changed
```

- **Syntax** (`tokenize`, `parse`): columns as `[Name]` (`[@Name]` is this row's value inside an
  aggregate), numbers (`2%` is 0.02, `5m` five minutes in ms), "text", TRUE/FALSE, `+ - * / ^ &`,
  comparisons, `IN`, `BETWEEN`, `LIKE`, `AND OR NOT`. The studio's editor colors with the same
  tokens, so the two never disagree.
- **Checking** (`checkExpr`, `compileExpr`): types (number, text, true or false, date), unknown
  columns and functions with "did you mean", argument counts with the signature; each issue has a
  range and, where it can, a fix.
- **Functions** (`FUNCTIONS`, with family, signature and a line of help for completion): logic,
  math, text, date and time, and book aggregates: SUM, AVERAGE, COUNT, COUNTA, ROWS, MIN, MAX,
  MEDIAN, STDEV, PERCENTILE, RANK and the …IF / …IFS family, over BOOK (every row, the default) or
  VISIBLE (rows that pass the filters). Change functions read the history the grid keeps for the
  columns expressions use: PREV, CHANGE, PCT_CHANGE and UPDATED_WITHIN, and IS_EDITED for a row.
- **`AggregateEngine`**: keeps every aggregate up to date by delta, so a transaction costs its rows,
  not the book. SUM, COUNT, AVERAGE, STDEV and the …IF family are exact; MIN and MAX rescan only when
  the extreme leaves; MEDIAN, PERCENTILE and RANK re-sort at most every 250 ms while rows change.
  20 rules and 5 calculated columns over 50,000 rows: a full pass about 190 ms, a 500-row update
  about 1 ms (`test/expr.test.ts`).
