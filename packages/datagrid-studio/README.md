# @widgetstools/datagrid-studio

Grid Studio for [`@widgetstools/datagrid`](../datagrid/README.md): the column sheet, built from
shadcn/ui components (Radix + Tailwind) with the design system's tokens. The grid loads it the
first time it opens, so apps that never customize a column never download it.

```tsx
<DataGrid gridId="orders-blotter" seed={seed} studio={() => import('@widgetstools/datagrid-studio')} />
```

The sheet is styled with Tailwind classes, so the app's Tailwind build must scan this
package, next to the design system's Tailwind setup:

```css
@import 'tailwindcss';
@import '@widgetstools/design-system/tailwind.css';
@source '../node_modules/@widgetstools/datagrid-studio/src';
```

## The column sheet

A sheet over the right edge of the grid, for one column at a time; clicking a cell in another
column switches it to that column. Its header picks the column, applies a preset number format,
and holds the ⋯ menu (Edit as JSON, Reset column). Below, two tabs with the same sections:

- **Cells**: templates on the column (add, take off, save its look, delete a saved one), number
  format (numeric columns: style, currency, decimals, …) and for any column a date or time format
  and an Excel format code, checked as you type, text, fill and alignment, borders, cell parts (with
  pill, heat map and sparkline), and **Live cues**: Flash (Off, On change, Up and down), the data
  bar's length (largest in the column, or against another column) and a color per pill value.
- **Header**: label, tooltip and icon, text, fill and alignment, borders, header parts.
- **Editing** (with `expressions`): who can edit (as the grid sets it, Never, Always, or When… a
  condition, with how many rows it allows now), the editor (text, number with lowest, highest and
  step, date, a list of choices, checkbox), and checks on a new value: a condition for a bad value,
  Block or Warn, and the message.

There is no preview: every change applies to the grid at once, so the grid is the preview. A
changed row shows its label in full color and a reset button. The footer counts the column's unsaved
changes (click for the list by area) and closes the sheet. Every control makes one layout operation
(see `@widgetstools/grid-config`), so ⌘Z / ⇧⌘Z undo and redo inside the sheet. Text fields change
the layout on Enter or when you leave them; Escape in a text field puts the text back, and Escape
elsewhere closes the sheet.

"All columns" in the header opens the column list beside the editor: every column in the grid's
order, under its group, with search, show, pin and width. Select columns and press Group to put
them under a new header; pick a group to edit it. The group editor has two tabs like the column
editor: **Columns** (label; each member with when it shows, Always, Open or Closed, and a remove
button; Add column; Keep together; a line saying what shows while open and while closed) and
**Header** (the group header's text, fill, alignment and borders). Ungroup is in the list and in the
group's footer.

**Calculated columns and rules** open from the column menu or the editor's ⋯ menu:

- **Add calculated column**: name, place (after which column) and formula, with the result type
  and the formula's value in the first rows before anything changes; "Add column" then opens it in
  the column editor, where it is formatted like any other.
- **Rules**: the list on the left, checked top to bottom (switch each on or off, Alt+↑/↓ to
  reorder, the rows each matches now); the editor on the right: target (cells, whole row, header)
  and columns, the condition (Apply, or ⌘Enter, once it checks; "matches 214 of 2,000 rows" as you
  type), the style (the same text, fill and border sections as cells), for cells rules **Numbers in
  matching cells** (the column sheet's number rows, without sign colors), Flash when a row starts
  to match, a Corner mark color, and Stop checking later rules.
- **Alerts** (with `alerts`): the list on the left (switch, severity, each row or whole book) with
  a **Log** tab of what fired (Clear log); the editor on the right: what it checks, the condition
  ("matches 5 of 2,000 rows", or "true now" for the book; a book alert that reads a row is refused),
  severity, the message with `{Column}` and `{EXPRESSION:+0.0%}` filled in, flash row, the quiet
  period, and Test now, which shows the toast with today's values.

**Grid options** (with `gridOptions`, the grid's current values; the grid's toolbar button, or the
palette, opens it with `{section: 'options'}`) is a drawer of its own with every AG Grid option from
grid-config's catalogue: search, All / Changed / Most used, grouped by module, each with its
description, default, a "rebuilds grid" badge where it applies, and a control by kind (Switch,
number or text field, Select of its values, a JSON editor, `ExprField` for `getRowHeight`, or a note
for options set in code). A changed option is marked and has a reset button. One that rebuilds the
grid asks first in an AlertDialog. Its **Appearance** view sets the layout's density (Compact,
Normal, Comfortable) and grid colors, each with a light and a dark value and a reset.

**`CommandPalette`** (⌘K in the grid) searches, by any words, three groups: **Do it now** (undo and
redo, the grid's own `actions`, and every column's sheet settings as layout operations, by the
column's label or own name), **Open** (customize a column, the column list, rules, calculated
column, alerts, grid options, through `onOpen`) and **Grid option** (opens the panel at it). ↑/↓
move, Enter runs, Escape closes.

Every expression is typed in `ExpressionEditor` (CodeMirror 6): columns complete after `[`,
functions with their signature and help, mistakes are underlined with the message and a fix where
there is one (an unknown column offers the closest name), and the line below shows the result type.
It colors and checks with grid-config's own tokenizer and compiler.

`ColumnInspector` takes the grid's `LayoutController`, the columns it can switch between (with
their hidden, pinned and width state), the column shown, and `onColumnChange` / `onClose`; with
`onColumnState` the list can show, pin and size columns; with `expressions` (the grid's
`ExpressionRuntime`, or anything with `columns`, `check`, `status`, `count` and `preview`) it offers
rules, calculated columns and the Editing tab; with `alerts` (the grid's alert log and a `test`
function) the Alerts panel; with `gridOptions` the Grid options panel. It depends on `@widgetstools/grid-config` only.

## Pieces

- `src/ui`: shadcn/ui components in the studio's dense sizes (Button, Input, Label, Tabs, Sheet,
  DropdownMenu, ToggleGroup, Select, Switch, Checkbox, Popover, Tooltip, Badge, Textarea,
  AlertDialog).
- `ColumnInspector.tsx` (the studio and the column editor), `ColumnTree.tsx` (the column list),
  `GroupEditor.tsx`, `RulesPanel.tsx` (rule list and editor), `CalculatedEditor.tsx`,
  `EditingTab.tsx`, `AlertsPanel.tsx` (alert list with the toast limit, log and editor), `FiltersPanel.tsx` (saved
  filters with live counts, their editor, and the link to another grid: which grid, which columns
  match, and what shows before a row is picked; it needs the `linkable` prop), `OptionsPanel.tsx`,
  `CommandPalette.tsx`, `types.ts`.
- `src/composites`: what the editors share: `StudioShell` (the sheet, list pane and editor header
  and footer), `TextSections` (text, fill and alignment), `FieldRow` and `Section` (label, reset), `StyleFields`,
  `ColorField` (token swatches or any CSS color), `BorderEditor` (per side), `OrderedList` (drag by
  the grip, or Alt+↑/↓), `Stepper`, `AlignField`, `CommitInput`, `ExpressionEditor` and `ExprStatus`, and `ExprField` (an expression applied
  with Apply or ⌘Enter once it checks, with Revert; `builder` adds "Build without typing"), and
  `ConditionBuilder` (column, a test that suits its type, a value, line by line, all or any; `writeCondition`
  writes the expression). Rules (Leave out and Delete included), alerts and saved filters can all be made
  with it.
- `src/lib/changes.ts`: which properties differ from the saved layout, for the footer's list.

`npm test`, `npm run typecheck`, `npm run build` (from this folder, or with `-w @widgetstools/datagrid-studio`).
