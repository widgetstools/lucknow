# @widgetstools/datagrid-studio

Grid Studio for [`@widgetstools/datagrid`](../datagrid/README.md): the column inspector, built from
shadcn/ui components (Radix + Tailwind) with the design system's tokens. The grid loads it the
first time it opens, so apps that never customize a column never download it.

```tsx
<DataGrid gridId="orders-blotter" seed={seed} studio={() => import('@widgetstools/datagrid-studio')} />
```

The inspector is styled with Tailwind classes, so the app's Tailwind build must scan this
package, next to the design system's Tailwind setup:

```css
@import 'tailwindcss';
@import '@widgetstools/design-system/tailwind.css';
@source '../node_modules/@widgetstools/datagrid-studio/src';
```

## The column inspector

Tabs for the header, the cells, the number format and the column's JSON, in collapsible sections
of labelled rows. A dot marks every row that differs from the default; click it to reset the row.
The footer counts the column's unsaved changes (click for the list), resets the column, and closes.
Every control makes one layout operation (see `@widgetstools/grid-config`), so ⌘Z / ⇧⌘Z undo and
redo inside the panel, and Escape closes it. Text fields change the layout on Enter or when you
leave them.

`ColumnInspector` takes the grid's `LayoutController`, the columns it can switch between, the
column shown, and `onColumnChange` / `onClose`. It depends on `@widgetstools/grid-config` only.

## Pieces

- `src/ui`: shadcn/ui components in the studio's dense sizes (Button, Input, Label, Tabs,
  Accordion, ToggleGroup, Select, Switch, Checkbox, Popover, Tooltip, Badge, Textarea).
- `src/composites`: what the editors share: `FieldRow` (label, change dot, reset), `StyleFields`,
  `ColorField` (token swatches or any CSS color), `BorderEditor` (per side), `OrderedList` (drag by
  the grip, or Alt+↑/↓), `ChangeList`, `Stepper`, `AlignField`, `CommitInput`.

`npm test`, `npm run typecheck`, `npm run build` (from this folder, or with `-w @widgetstools/datagrid-studio`).
