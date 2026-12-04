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

- **Cells**: number format (numeric columns), text, fill and alignment, borders, cell parts.
- **Header**: label, tooltip and icon, text, fill and alignment, borders, header parts.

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
  type), the style (the same text, fill and border sections as cells), and Stop checking later rules.

Every expression is typed in `ExpressionEditor` (CodeMirror 6): columns complete after `[`,
functions with their signature and help, mistakes are underlined with the message and a fix where
there is one (an unknown column offers the closest name), and the line below shows the result type.
It colors and checks with grid-config's own tokenizer and compiler.

`ColumnInspector` takes the grid's `LayoutController`, the columns it can switch between (with
their hidden, pinned and width state), the column shown, and `onColumnChange` / `onClose`; with
`onColumnState` the list can show, pin and size columns; with `expressions` (the grid's
`ExpressionRuntime`, or anything with `columns`, `check`, `status`, `count` and `preview`) it offers
rules and calculated columns. It depends on `@widgetstools/grid-config` only.

## Pieces

- `src/ui`: shadcn/ui components in the studio's dense sizes (Button, Input, Label, Tabs, Sheet,
  DropdownMenu, ToggleGroup, Select, Switch, Checkbox, Popover, Tooltip, Badge, Textarea).
- `ColumnInspector.tsx` (the studio and the column editor), `ColumnTree.tsx` (the column list),
  `GroupEditor.tsx`, `RulesPanel.tsx` (rule list and editor), `CalculatedEditor.tsx`, `types.ts`.
- `src/composites`: what the editors share: `StudioShell` (the sheet, list pane and editor header
  and footer), `TextSections` (text, fill and alignment), `FieldRow` and `Section` (label, reset), `StyleFields`,
  `ColorField` (token swatches or any CSS color), `BorderEditor` (per side), `OrderedList` (drag by
  the grip, or Alt+↑/↓), `Stepper`, `AlignField`, `CommitInput`, `ExpressionEditor` and `ExprStatus`.
- `src/lib/changes.ts`: which properties differ from the saved layout, for the footer's list.

`npm test`, `npm run typecheck`, `npm run build` (from this folder, or with `-w @widgetstools/datagrid-studio`).
