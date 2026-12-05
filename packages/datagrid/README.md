# @widgetstools/datagrid

A React component that hosts a **vanilla JavaScript AG Grid Enterprise** grid (created with
`createGrid`, not the AG Grid React wrapper) under a head section of toolbars:

```
┌──────────────────────────────────────────────────────────────┐
│ Main toolbar         title · row count · panels · sizing · export
│ Format toolbar       style · colors · number formats · presets│
│ Quick filter toolbar search all columns · "N of M rows"      │  head: each toolbar
│ Edit toolbar         editing · rows · edit bar · keys · journal│  can be hidden
│ Custom toolbar       your children                           │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│                AG Grid (fills the remaining height)          │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

Hidden toolbars take no space. When every toolbar is hidden the head disappears and the grid fills
the whole component.

## Install

The package lives in this npm workspace. From another workspace package:

```bash
npm install @widgetstools/datagrid @widgetstools/design-system ag-grid-community ag-grid-enterprise react react-dom
```

React (18 or 19) and AG Grid (36) are peer dependencies, so the app controls their versions.

## Usage

```tsx
import { DataGrid } from '@widgetstools/datagrid';
import type { GridOptions } from 'ag-grid-community';
import '@widgetstools/datagrid/style.css';
import '@widgetstools/design-system/tokens.css'; // or tailwind.css in a shadcn app

const gridOptions: GridOptions<Order> = {
  columnDefs: [
    { field: 'symbol' },
    { field: 'qty', type: 'numericColumn' },
    { field: 'price', type: 'numericColumn' },
  ],
  getRowId: (p) => p.data.orderId,
};

export function Blotter({ feed }: { feed: OrderFeed }) {
  return (
    <div style={{ height: 600 }}>
      <DataGrid<Order>
        title="Orders"
        gridOptions={gridOptions}
        licenseKey={import.meta.env.VITE_AG_GRID_LICENSE_KEY}
        onGridReady={(api) => {
          // From here on, the grid is driven through its API, not through React.
          feed.snapshot().then((orders) => api.setGridOption('rowData', orders));
          feed.onChange((changes) => api.applyTransactionAsync(changes));
        }}
      />
    </div>
  );
}
```

The component fills its parent (`height: 100%`), so give the parent a height. Import the stylesheet
and the design system's tokens once in your app (see [Theming](#theming)).

### React places the grid; the grid API drives it

The grid is vanilla AG Grid, created once and never bound to React state:

- **Created once.** `gridOptions` (with the initial `rowData` and `columnDefs`) is read when the grid
  is created; later renders never push anything into it. There are no `rowData` / `columnDefs` props
  to keep in sync.
- **Changed through `GridApi`.** Get it from `onGridReady` or, inside the grid, `useDataGrid()`. Use
  `applyTransactionAsync` for streaming updates, `applyTransaction` for one-off changes,
  `setGridOption` for anything else.
- **Re-rendering the page costs the grid nothing.** `DataGrid` is memoized and ignores the props it
  only reads at creation or on use (`gridOptions`, `modules`, `licenseKey`, `onGridReady`, `newRow`,
  `exportFileName`), so inline objects and callbacks are fine.
- **Toolbars read from the grid, never write state into it.** Each reads what it shows on the grid
  events that can change it, at most once per animation frame, and re-renders only when that value
  changes. A stream of price updates that leaves the row count alone renders nothing.
- **The quick filter box is uncontrolled.** Typing goes to the grid's `quickFilterText` (debounced)
  without rendering React, and the box follows the grid when the filter is set through the API.
- **Formats go through column definitions, and only when they change.** Every column setting
  (styles, borders, number format, header label, icon, cell parts) is part of that column's
  definition, given to the grid in `columnDefs` and changed with `setGridOption('columnDefs', …)`.
  A change replaces the definitions once, then refreshes only the changed columns' cells and the
  header. Navigating, selecting and live updates never touch column definitions.

### Hiding toolbars

Every toolbar is visible unless set to `false`:

```tsx
<DataGrid toolbars={{ format: false, edit: false }} … />
```

Toolbar ids: `main`, `format`, `quickFilter`, `edit`, `custom`.

Users can also show and hide toolbars themselves: a small pill on the grid's top edge, centered,
opens a thin floating bubble with a switch per toolbar (Escape or a click outside closes it). The
grid keeps that choice as its own UI state. `toolbars` sets the starting point (and resets it when
you pass different values), `onToolbarsChange` tells you what the user picked, and
`toolbarSwitcher={false}` removes the pill:

```tsx
const [toolbars, setToolbars] = useState<ToolbarVisibility>({ edit: false });
<DataGrid toolbars={toolbars} onToolbarsChange={setToolbars} … />
```

### A custom (fifth) toolbar

Children become a fifth toolbar under the built-in ones. Inside it, `useDataGrid()` gives you the grid
API, and `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator` and `ToolbarSpacer` match the built-in
look:

```tsx
import { DataGrid, ToolbarButton, ToolbarSpacer, useDataGrid } from '@widgetstools/datagrid';

function OrderActions() {
  const { api } = useDataGrid<Order>();
  return (
    <>
      <ToolbarButton label="Expand all" onClick={() => api?.expandAll()} disabled={!api} />
      <ToolbarSpacer />
      <ToolbarButton label="Open orders only" onClick={() => api?.setFilterModel({ status: { filterType: 'set', values: ['NEW'] } })} />
    </>
  );
}

<DataGrid customToolbarLabel="Order actions" …>
  <OrderActions />
</DataGrid>
```

The custom toolbar appears only when there are children, and `toolbars={{ custom: false }}` hides it.

## Props

| Prop | Type | Default | |
|---|---|---|---|
| `gridOptions` | `GridOptions` | | Any AG Grid option, including the initial `rowData` and `columnDefs`. Read once, when the grid is created; change the grid through its API afterwards. |
| `title` | `ReactNode` | | Shown at the start of the main toolbar. |
| `toolbars` | `{ main?, format?, quickFilter?, edit?, custom?: boolean }` | all shown | Toolbar visibility. Users can change it with the switcher; new values reset it. |
| `onToolbarsChange` | `(visibility) => void` | | Called when the user shows or hides a toolbar with the switcher. |
| `toolbarSwitcher` | `boolean` | `true` | The pill on the top edge that opens the toolbar switches. |
| `children` | `ReactNode` | | Content of the custom toolbar. |
| `customToolbarLabel` | `string` | `"Custom toolbar"` | Accessible name of the custom toolbar. |
| `colorScheme` | `'light' \| 'dark'` | follow page | Force light or dark for this grid. Unset: follows `<html class="dark">`. |
| `modules` | `Module[]` | `[AllEnterpriseModule]` | AG Grid modules for this grid. Read once. |
| `licenseKey` | `string` | | AG Grid Enterprise key, set at creation. Without it the grid shows a watermark. |
| `newRow` | `() => Partial<TData>` | `{}` | Builds the row the Add row button inserts. Read on click. |
| `exportFileName` | `string` | `"export"` | File name for CSV and Excel exports. Read on click. |
| `gridId` | `string` | — | Turns on saved layouts and names this grid in `seed.json` and storage. Read once. |
| `seed` | parsed `seed.json` | — | Global layouts, the default layout, and columns/options when `gridOptions` has none. Checked, read once. |
| `layoutStorage` | `LayoutStore \| false` | IndexedDB | Where layouts are kept; `false` keeps them in memory. Read once. |
| `studio` | `() => Promise<StudioModule>` | — | Turns on Grid Studio, loaded the first time it opens: `studio={() => import('@widgetstools/datagrid-studio')}`. Read once. |
| `onGridReady` | `(api: GridApi) => void` | | Called with the grid API: the way to drive the grid. Called again when a grid option that only applies at creation makes the grid again. |
| `bridge` | `() => Promise<{ connectBridge }>` | — | Development only: connects the grid to Grid Studio's MCP server, so Copilot or Claude Code can read it and change its layout. Pass it behind `import.meta.env.DEV` (see below). Needs `gridId`. Read once. |
| `assistant` | `{ url, holdBack?, sample?, headers? }` | — | Turns on the assistant (**Ask**, ⌘J): the endpoint the app mounts with `@widgetstools/grid-assistant`, column ids never shared, sample rows per request (50), and headers such as the app's auth token. Needs a studio that exports `AssistantPanel`. Read once. |
| `onAlert` | `(notice: AlertNotice) => void` | | Called for each alert that fires and each warning a check raises on an edit, for sound, desktop notifications or a log. Read once. |
| `className`, `style` | | | Applied to the root element. |

### Defaults the component adds

These are merged under your `gridOptions`, so anything you set wins:

- `theme: agGridTheme` from `@widgetstools/design-system/ag-grid` (light and dark modes)
- `rowSelection: { mode: 'multiRow', checkboxes: false, headerCheckbox: false, enableClickSelection: true }`
- `cellSelection: true`, so cell ranges choose the columns the format toolbar formats
  (click and Ctrl/Shift-click select rows for Delete)
- `undoRedoCellEditing: false`: the edit journal undoes cell edits instead (see Bulk edits and the journal)
- `sideBar: { toolPanels: ['columns', 'filters'], hiddenByDefault: true }` (opened by the main toolbar)
- `defaultColDef.filter: true`
- `invalidEditValueMode: 'block'`, so a value a check refuses keeps the editor open with the message
  (Escape cancels the edit)

## The toolbars

**Main.** Title and row count; the alerts bell; Columns and Filters buttons that open the side bar panels (only shown
when a side bar is configured); Autosize, Fit and Reset for column layout; CSV and Excel export
(each shown only when its AG Grid module is registered).

**Format.** A single row of boxed controls, like a spreadsheet ribbon. When the grid is too narrow
for all of them, the row scrolls, with chevrons at both ends, and the ⋮ More menu stays pinned at
the right. It works on the **selected columns**: every column of the selected cell ranges (drag across
cells; the default `cellSelection: true` turns ranges on), or else the column of the focused cell.
The count box shows how many columns are selected, and the name box shows the first one.

| Control | What it does |
|---|---|
| Cells / Header | Switch between formatting the cells and formatting the column headers |
| B · I · U | Bold, italic, underline |
| Align left / center / right, font size | Alignment and a font size from 9 to 20px |
| Text color, fill color, borders | Colors from the design tokens, so they follow light and dark mode; a border on all sides or one side |
| $ · % · # | Currency (USD), percent, thousands separator |
| Number format menu (`# TICK32`) | Numbers (numeric columns): General, Number, Currency, Accounting, Percent, Basis points, Scientific, Bond 32nds (`99-16+`), 32nds and quarters or eighths (`99-162`), Duration (`1:02:03`). Dates and times (any column): ISO, Day-Mon-Year, UK, US, long and weekday dates, date and time, and times to the millisecond, as Excel codes |
| Fewer / more decimals | Decimal places, starting from 2 |
| Templates | Price, Quantity, Notional, P&L, Change %, Spread, Bond price, Highlight, Subtle, and the layout's saved templates. Picking one stacks it on the selected columns (ticked when on, picked again to take it off); the column's own settings win over its templates. "Save this look as…" saves what the first column shows as a template (the same name updates it) |
| Auto | Format from the data: numbers right-aligned with the decimals they use (up to 4) and separators for large values; text left-aligned |
| Format painter | Copies the first selected column's format; select other columns to paint it on |
| ƒ Color by sign | Positive numbers green, negative red |
| Column | Opens AG Grid's column menu (pin, size, sort, group) |
| Undo / redo | Takes back or reapplies the last format change; the tooltip names it ("Undo “Price and Qty: bold”"). ⌘Z and ⇧⌘Z (Ctrl+Z, Ctrl+Y) work while the toolbar has focus |
| ⋮ More | Clear header format, clear format, copy format to all columns, clear all formats |

Number controls are enabled for numeric columns in Cells mode. Formats live in the grid's
**layout** (from [`@widgetstools/grid-config`](../grid-config)), keyed by column id, so give computed
columns (`valueGetter`) a `colId`. Every toolbar action is one checked operation on the layout, so a
change to many columns is one undo step. Changes to many columns at once (templates, Auto, copy to
all, clear) also show a short notice with an Undo button. Your own `cellStyle`,
`valueFormatter` and `cellClassRules` still apply; the format is layered on top.

A column counts as numeric when its `cellDataType` is `number`, its `type` includes `numericColumn`,
or its first displayed value is a number.

**Quick filter.** Filters rows on every column (`quickFilterText`, debounced by 150 ms). Escape clears
it. Shows "N of M rows" while anything filters, and a Clear column filters button while column
filters are set. Below it, the layout's **saved filters** as pills, with
Save filter, Edit filters and Filter row (see Saved filters and row rules).

**Edit.** Editing on/off sets `defaultColDef.editable` (a column's own `editable` still wins). Add row
inserts `newRow()` at the top and, when editing is on, starts editing its first editable cell. Delete
removes the selected rows. The edit bar, Keys and the journal follow, under Bulk edits and the journal.
Undo and Redo undo cell edits (format changes have their own undo, in the format toolbar).

All grid changes go through AG Grid's transaction API, so `getRowId` is recommended for
predictable updates.

## Saved layouts

Give the grid an id, and optionally the app's `seed.json`, to turn on layouts:

```tsx
import seed from './seed.json';

<DataGrid gridId="orders-blotter" seed={seed} gridOptions={{ rowData }} />
```

A layout keeps the column formats and the column arrangement: widths, order, pinning, hidden
columns, sort, filters and grouping (not scroll, focus or selection). The layout menu in the main
toolbar shows the layout's name and version, with a dot and Save / Discard while there are unsaved
changes. ⌘S (Ctrl+S) saves while focus is in the grid.

- **Global layouts** come from `seed.json` (`grids.<gridId>.layouts`) and are read-only: changes to
  one are saved as a new layout. `defaultLayout` picks the one a grid opens with. Raising
  `seedVersion` drops unsaved edits of the old global layouts.
- **My layouts** are saved in this browser (IndexedDB). Every save is a new version; History shows
  each version's changes against the draft, and Restore makes it the draft again (undoable).
- **Drafts**: unsaved changes are kept per layout, so switching layouts or reloading loses nothing.
- **Export** writes a `.gridlayout.json` file (or copies it); **Import** checks a file, shows what
  each layout would change, and imports it as a copy or as a new version of yours. Imported
  layouts are listed under "Shared with me".
- **Use as my default** picks the layout a grid opens with; otherwise it reopens the last one shown.

When `gridOptions` has no `columnDefs`, the grid takes its columns from the seed
(`colId`, `field`, `headerName`, `type`, `width`, `editable`), so a grid can boot from `seed.json`
with only row data. The seed's `gridOptions` (plain JSON) apply under the app's own.

## Customizing a column (Grid Studio)

With the `studio` prop, a column can be customized in a sheet over the right edge of the grid: from
"Customize column…" in the column menu, the Customize button in the main toolbar, or ⌘I (Ctrl+I)
on the focused cell. While it is open, clicking a cell in another column switches it to that
column. The sheet is
[`@widgetstools/datagrid-studio`](../datagrid-studio/README.md), loaded only when it first opens.

Everything it changes is part of the layout, so it is undoable, counted as unsaved changes and
saved with the layout:

- **Header**: label and tooltip, text style, fill, alignment, an icon before or after the label,
  and which header parts show, in which order (label, sort indicator, filter button, menu button).
- **Cells**: font, size, weight, italic, underline, letter case, color, fill, alignment, borders
  per side (1–3px, solid, dashed or dotted, any color), and cell parts in any order: a change
  arrow, the value or the value as a pill (a color per value, such as BUY and SELL), a data bar
  (against the column's largest value or another column, such as Filled against Qty), a change
  badge, a heat map tint and a sparkline of the row's last 30 values.
- **Live cues**: a changed cell flashes, or flashes green when it went up and red when it went
  down (`enableCellChangeFlash` with a class per direction).
- **Format**: number style (with any ISO currency, accounting, finer bond ticks and durations),
  decimals, separators, K/M/B scale, negatives as -1.00 or (1.00), red for negatives, a prefix and
  suffix, date and time formats, an Excel format code (`#,##0.00;[Red](#,##0.00)`), and stacked
  templates, built-in or saved in the layout.
- **Groups**: a header over some columns. The group editor has the column editor's shape: on
  **Columns**, the label, the members (add, remove) and when each shows (Always, Open or Closed:
  any Open or Closed column gives the header an open/close button), and Keep together; on
  **Header**, the group header's text, fill, alignment and borders.

Grouping also starts from the grid. Dragging a column onto another only moves it, as in AG Grid:

- **Format toolbar → Group**: select cells across two or more columns, press Group; the sheet opens
  on the new group to name and style it.
- **Column menu**: "Group N selected columns" (when the selected cells cover this column and others),
  "Group columns…" (the column list, with this column ticked), and for a grouped column "Customize
  group…" and "Ungroup". Right-click a group header for "Customize group…" and "Ungroup".

## Calculated columns and rules

Both live in the layout (undoable, saved with it) and are written in one Excel-like language (see
[`@widgetstools/grid-config`](../grid-config/README.md#expressions)), typed in the studio's
expression editor:

- **Calculated columns**: "Add calculated column…" in the column menu (placed after that column), or
  ⋯ → Add calculated column in the sheet; "Edit formula…" for one that exists. They sort, filter,
  group and format like any other column. They may use each other; a cycle is an error in the
  editor, never at runtime.
- **Rules**: "Rules…" in the column menu or the sheet's ⋯ menu. Each colors matching cells of some
  columns, whole rows, or headers (a header rule reads aggregates, not rows), with a live match count;
  rules are checked top to bottom, the first wins where two match, and "stop" keeps later rules off
  what it matches. A rule can also flash its cells when a row starts to match (`flashCells`, not
  for rows that already matched), put a colored mark in the cell's top right corner (a row
  rule: the row's first cell), and, for cells rules, write the matching cells' numbers another
  way (`[Notional] > 1000000` in millions, say), key by key over the column's own format. A row
  whose format changes because another column moved is repainted with its batch.

`ExpressionRuntime` (one per grid) compiles them against the grid's columns. Calculated columns
become columns with a value getter; rules become `cellClassRules` and `rowClassRules` plus one
stylesheet scoped to the grid. Aggregates are kept by delta from every transaction
(`applyTransaction`, `applyTransactionAsync`, edits; a new `rowData` reloads them), and a change
refreshes only the cells, rows and headers whose expressions read it, once per frame.

## Editing and alerts

Also in the layout, from the sheet's **Editing** tab and the **Alerts** panel ("Alerts…" in the
column menu or the sheet's ⋯ menu):

- **Who can edit** a column: as the grid sets it, never, always, or the rows a condition picks
  (`[Status] = "NEW"`). Cells are only editable while Edit is on in the edit toolbar.
- **Editor**: text (most characters), number (lowest, highest, step), date, a list of choices, or a
  checkbox, as `cellEditor` and `cellEditorParams`.
- **Checks** on a new value, as `cellEditorParams.getValidationErrors`: the condition reads the row
  as it would be after the edit. Block keeps the editor open with the message; Warn lets the value
  in and shows a toast.
- **Alerts**: a row alert checks the rows each transaction changed and fires for a row when its
  condition turns true; a book alert checks aggregates after each transaction. New `rowData`, and a
  new or changed alert, only note where things stand: nothing fires for what was already true. An
  alert then stays quiet for its quiet period (30 s by default, per row for row alerts).

A fired alert shows a toast over the grid's bottom right corner (info 5 s, warning 8 s, critical until
dismissed) with Show row and Snooze 10 min, may flash its row, goes to the log in the Alerts panel
(the latest 500), and calls `onAlert`. Sound and desktop notifications are the app's to add there.

A fast market can't flood the toasts: at most five every 10 seconds (the layout's `alertLimit`, set
under the Alerts panel's list). What that holds back comes as one toast when a slot frees ("42 alerts:
Price jump 40, Big fill 2", at the highest severity among them), and while alerts keep coming they
keep being summed up, once every 10 seconds, until a quiet 10 seconds. The **bell** on the main toolbar
(once the layout has alerts or a notice was logged) counts what came since it was last opened, lists
the latest 20 (a click shows the row) and has **Pause toasts**: alerts still fire and are logged and
counted, and turning it off shows one toast for what came meanwhile. `onAlert` still hears every
notice. `useDataGrid().alerts` is the `AlertCenter`: `log`, `unread`, `markRead()`, `paused`,
`pause(on)`, `onToast(fn)` and `onChange(fn)`.

`AlertWatcher` checks row alerts for at most `ALERT_BUDGET_MS` (2 ms) a frame and leaves the rest
of a batch for the next frame, so a burst never blocks the page. With 20 row alerts on a 50,000-row
book, a 500-row transaction checks 25–35 rows in the first 2 ms and the rest over the next 8–9 frames (about 2 ms each)
(`test/alerts.test.ts` logs the numbers). The runtime keeps the last change of each column an
expression reads, for PREV, CHANGE, PCT_CHANGE and UPDATED_WITHIN, and which rows were edited, for
IS_EDITED.

Live cues stay inside the same budget: on a 50,000-row book, a 500-row price batch with tick flash,
sparkline, heat, change arrow, data bar, pills, a flashing and marking rule and a rule format takes
about 1 ms more than on a plain grid (`test/visual/budget.test.tsx`, in Chromium, fails over 2 ms).
Data bars and heat keep each column's largest value from the batches rather than reading every row.

## Bulk edits and the journal

The edit toolbar's **edit bar** changes many cells at once: pick = + − × ÷, type an amount (`1.01`,
`-5`, `1,250`, and with k/M/B shorthand `1.5k`, `2M`) and press Enter or Apply. It goes to a range of
more than one cell, else the selected rows in the focused column, else the focused cell; the bar shows
how many. Set also takes text for text columns.

Each cell is checked before anything is written, as if typed: the cell must be editable (editing on,
and the column's who-can-edit), not calculated, a number for + − × ÷ (and not ÷ 0), within the number
editor's lowest and highest, and passing the column's blocking checks. A change of up to 50 cells
(the layout's `edit.confirmAbove`) with nothing refused goes straight in. A bigger one, or one that
leaves cells alone, opens a **preview** first: the count, the first five cells before → after, and
how many cells are left alone and why ("500 cells left alone: Price must be above zero"). Apply writes
every row in one transaction, so live updates, rules, cues and alerts see one batch.

**Keys** binds + and − (nudges) and letters (shortcuts, H → × 100) to an operation and an amount,
on the focused column or every number column, optionally only on rows an expression picks (`when`).
They act on the same cells as the bar while a grid cell has focus and no editor is open; a letter
that a key binds no longer starts the editor there. A new layout has none, so a stray key never edits
a cell. The same menu sets how many cells a change may touch before it asks. Keys and the threshold
live in the layout (`edit`, ops `edit.saveKey`, `edit.removeKey`, `edit.update`).

The **journal** (the "N to undo" menu) lists every edit, newest first: time, source (Cell, Paste,
Fill, Edit bar, Nudge, Shortcut, App), what, how many cells, the row, before and after for one cell,
and Done or Undone. A paste or fill of many cells is one entry. Undo, Redo, ⌘Z / Ctrl+Z and
⌘⇧Z / Ctrl+Y (while the grid has focus) and **Undo to here** undo and redo whole entries, writing
the values back in one transaction. It keeps the latest 200 entries for this session; it is not saved.
`useDataGrid().journal` is the `EditJournal`: `plan(op, value)`, `apply(plan)`, `undo()`, `redo()`,
`undoTo(id)`, `entries` and `subscribe(fn)`, for your own edit controls.

Repricing 500 selected orders (× 1.01) is one previewed, checked change, one journal entry and one
undo; the click, the write and the repaint take well under half a second on a 2,000-row book
(`test/visual/edits.test.tsx`).

## Saved filters and row rules

A **saved filter** (a layout `view`: a name, a condition and a pill color) shows as a pill under the
quick filter, with its live count: the rows it matches of all rows, whatever else filters, kept up to
date from transactions four times a second at most. One click shows only its rows; with several on,
a row must match every one. **Save filter** turns the column filters set now into a saved filter
(set, number and text filters, and their combinations; date filters are left out) and clears them,
so the new pill does the filtering. **Edit filters** opens the studio's Saved filters panel, and the
palette has "Filter by …" for each one.

**Filter row** turns on the floating filters. On columns with `agNumberColumnFilter` or
`agDateColumnFilter` they read typed text: `>100`, `<=5k`, `100..150`, `100-150`, `!=0` for numbers;
`2025-03-31`, `Q1 2025`, `Mar 2025`, `2025`, `today`, `this month`, `last 7 days`, `>2025-01-01` and
ranges for dates. Text it can't read is marked (the reason in its tooltip) and leaves the filter as it
was. A column's own `floatingFilterComponent` wins. AG Grid Enterprise's `filter: true` is the Set
filter, which keeps its own floating filter.

Two rule targets act on rows instead of styling them: **Leave out** hides the rows the condition holds
for while it holds, and **Delete** removes rows from the grid as they arrive or change to match
(`[Qty] = 0`). Both sit on the grid's external filter and transactions, next to the app's own
`isExternalFilterPresent` and `doesExternalFilterPass`, which still apply. `useDataGrid().views` is the
`RowViews`: `isOn(id)`, `toggle(id)`, `count(id)` and `subscribe(fn)`, for your own pills.

## Linked grids

A grid can follow the row picked in another grid on the page: the layout's `link` names that grid's
`gridId` and which columns must match (`{ grid: 'orders-blotter', match: [{ column: 'orderId', from:
'orderId' }], empty: 'none' }`), so clicking an order (or moving to it with the arrow keys) shows its
fills. Every `<DataGrid>` with a `gridId` publishes its focused row through `gridLinks`; the follower
filters on its external filter, with its pills and rules. A chip in the follower's quick filter bar names
the grid and the row ("Orders ORD-000012"); clicking it shows every row until it is clicked again.
`empty` says what shows before a row is picked: every row (the default) or none. The studio's Saved
filters panel sets it up ("Follow another grid"), and the link is saved with the layout. The demo's
Fills grid follows its Orders grid this way.

`test/visual/links.test.tsx` checks clicking an order and arrowing to the next one in the Fills grid,
and a flood of 200 alerts: a few toasts, 200 on the bell, and pause.

`test/visual/views.test.tsx` checks a pill's live count and one-click filter on 2,000 rows, leave-out
and delete rules on live updates, and typed filters saved as a pill.

## Copilot and Claude Code (development)

`@widgetstools/grid-mcp` is an MCP server that edits layouts in `seed.json` and `.gridlayout.json`
files, and changes the grids of an app running in development. To let it reach a grid, pass `bridge`
in development only:

```tsx
<DataGrid gridId="orders-blotter" bridge={import.meta.env.DEV ? () => import('@widgetstools/datagrid/bridge') : undefined} />
```

The grid connects to `ws://127.0.0.1:7457` and keeps trying while the server is not running. It sends
its columns, row count and layout. It answers expression checks with how many rows match, and
requests for sample rows. Operations from an MCP client are checked one by one; a bad one changes
nothing. Good ones show at once, with a bar above the grid: "claude-code changed this layout:
Notional cells: bold" with **Reject** (puts the layout back) and **Apply** (keeps the changes as
unsaved changes). Nothing is saved until the person saves the layout. The connection outlives the
grid being recreated, so the draft does too.

The bridge is a separate entry (`dist/bridge.js`), so it is in a production bundle only if the app
imports it there. `npm run build` ends with `scripts/check-bridge.mjs`, which fails the build if the
bridge's code turns up in any other file of `dist/`.

## The assistant

**Ask** on the main toolbar, or **⌘J** (Ctrl+J) in the grid, opens a sheet where people ask for
changes in words: "show Notional in millions", "make big sells stand out", "alert when Price
jumps". The answer streams in, and a set of changes previews in the grid at once as one undo step,
each change with a checkbox: unticking takes it out of the preview, **Apply N changes** keeps the
ticked ones as unsaved changes, **Discard** puts the layout back as it was, with nothing to undo.
Changes that take something away (a rule, an alert, a column's format) ask again before Apply. The
command palette offers "Ask the assistant: “…”" for anything typed into it.

"Why does this row look like this?" is answered in the grid, without the model: the rules that hold
for the focused row, with the values they read.

The model runs on the app's server, so its API key never reaches the browser. Mount the endpoint
from `@widgetstools/grid-assistant` and point the grid at it:

```ts
// server
import { createAssistant, toNodeHandler } from '@widgetstools/grid-assistant';
app.post('/api/grid-assistant', requireSignIn, toNodeHandler(createAssistant()));
```

```tsx
<DataGrid gridId="orders" studio={() => import('@widgetstools/datagrid-studio')} assistant={{ url: '/api/grid-assistant', holdBack: ['account'] }} />
```

Each request carries the columns with a summary of their values (smallest, largest and mean, or
the most common values), the layout, and 50 sample rows. Columns in `holdBack` are left out of all
three; the sheet says which ones ("Account is held back by this app"). The demo's dev server mounts
the endpoint at `/api/grid-assistant` (see `vite.config.ts`); it needs credentials in the
environment: `ant auth login`, or `ANTHROPIC_API_KEY`.

## Grid options and the command palette

**Grid options** on the main toolbar opens a drawer with every current AG Grid option (337 for 36.2), with
search, All / Changed / Most used, and a control by type: a switch, a number or text field, a list
of values, a JSON editor for objects and lists, and an expression for `getRowHeight`
(`IF([Qty] > 3000, 36, 28)`). An option that takes a function or a component says it is set in
code. What you set is part of the layout, saved and undone like the rest.

The grid applies them with `setGridOption`; clearing one puts the app's own value back. An option
the grid only reads at creation ("rebuilds grid") asks first, then makes the grid again with its
rows (client-side row model), column state, sort, filters and selection, so `onGridReady` is called
again with the new API: keep the latest one.

**⌘K** (Ctrl+K) in the grid opens the command palette: every setting the sheet has for every
column ("Bold Price", "Format Px as currency", "Align Qty header right"), undo and redo with what
they change, the toolbars' actions (autosize, fit, reset, editing on or off, export, save or discard
the layout), what it can open (a column, the column list, rules, alerts, a calculated column, grid
options) and the grid options themselves, which open the panel there. It needs a studio that
exports `CommandPalette`.

### How column settings reach the grid

Only through grid options. `ColumnSync` turns the layout into each column's definition:
`headerName`, `headerTooltip`, `headerComponentParams` (the header template), `headerStyle`,
`headerClass`, `cellStyle`, `cellClassRules`, `cellRenderer`, `valueFormatter`, `editable`,
`cellEditor` and `cellEditorParams`. The grid is
created with them in `columnDefs`; after that, `bindColumns` applies a layout change with one
`setGridOption('columnDefs', …)` and refreshes the changed columns. Each column's own values are
kept and put back when a setting is cleared, and definitions the app sets later get the layout's
settings again.

The layout's groups wrap top-level columns in `ColGroupDef`s (ids start with `wt-group:`, so the
app's own groups are left alone). They are built from `getColumnDefs()`, which carries each
column's width, sort, pinning and visibility, so grouping and ungrouping keep all of it; a group
takes the place of its first member. Show, pin and width in the column list are column state
(`applyColumnState`), not layout settings.

Guards against wasted work:

- Definitions are compared by value, so the copies `getColumnDefs()` hands back count as
  unchanged: nothing is replaced unless the layout asks for something different.
- The replacement `bindColumns` makes never starts another round.
- More than `MAX_COLUMN_UPDATES_PER_SECOND` (10) replacements in a second stop it, with an error in
  the console, rather than freezing the page.
- `test/columnDefs.test.ts` checks every kind of change: one replacement, none when repeated, none
  at boot, while idle or while navigating.

Styles are inline (the grid never removes an inline style, so every style the layout manages is
written, blank when unset). Borders are a layer drawn by `styles.css` from per-side values, so they
never hide the grid's focus and range borders. The package ships no runtime stylesheet.

## Theming

The grid and toolbars use [`@widgetstools/design-system`](../design-system/README.md): the grid
theme is its `agGridTheme`, and the toolbars use its CSS variables, which have shadcn/ui names
(`--card`, `--border`, `--primary`, `--radius`, …). Load them once in the app, either
`@widgetstools/design-system/tokens.css` or, in a shadcn/Tailwind app,
`@widgetstools/design-system/tailwind.css`. Another shadcn theme works too.

Dark mode follows the page: add the `dark` class to `<html>` (shadcn's convention, e.g. next-themes
or `useColorScheme()`), and the grid switches its AG Grid mode to match. `colorScheme="dark"` or
`"light"` forces one grid regardless of the page.

A layout can set its own **density** (compact or comfortable: row height, header height and font
size together) and **grid colors** (tick up and down, change flash, hover, selection, range,
alternate and pinned rows, header, grid lines), each with a light and a dark value. Colors go in a
stylesheet scoped to the grid; the heights are set as grid options, over the app's own unless the
layout's grid options set them, and clearing the density puts the app's back.

To use a different grid theme, pass it in `gridOptions.theme`, e.g. the design system's
`agGridCssVarTheme`, or one made with `createAgGridTheme({ params: { spacing: 4 } })`.

## Excel export

Every Excel export (the toolbar's, the palette's, or the app's own `api.exportDataAsExcel()` and
`getDataAsExcel()`) carries the layout's look: each column's number format as an Excel number
format code, so prices, quantities and P&L stay numbers in the file (`"€"#,##0.00`,
`[Color10]#,##0;[Red]-#,##0;#,##0` for sign colors, `[h]:mm:ss` for durations); dates and times as
date cells with their code; the column's text style and fill; and cells rules' fills and text.
Colors resolve as the grid shows them, with any tint laid over white. What Excel can't write (bond
ticks, decimals left to the value, a rule's number format) goes as the text the grid shows. Row
rules stay on screen only. An app's own `excelStyles` and `processCellCallback` still apply (its
callback replaces ours).

## Exports

- `DataGrid` and its props type `DataGridProps`
- `useDataGrid()` returns `{ api, formats, layouts, journal, views, alerts, openInspector, newRow, exportFileName }` inside `<DataGrid>`
- `AlertBell`; `gridLinks` (the page's `GridLinks`: `register`, `row(id)`, `list()`, `subscribe`) and the `LinkableGrid` and `PickedRow` types
- `RowViews` (saved filters, row rules and the row link), and `TypedFloatingFilter` with `typedFilterKind(colDef)` for typed filters on your own columns
- `EditJournal` and its types `EditPlan`, `EditCell`, `EditSource`, `JournalEntry`
- Grid Studio: the `StudioModule` and `ColumnInspectorProps` types and `headerTemplate`
- Toolbar pieces: `Toolbar`, `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator`, `ToolbarSpacer`, `Icons`
- `ToolbarSwitcher`: the pill and bubble of toolbar switches, if you want them elsewhere
- The built-in toolbars: `MainToolbar`, `FormatToolbar`, `QuickFilterToolbar`, `EditToolbar`. Hide one with
  `toolbars` and render your own version, or reuse one inside the custom toolbar.
- `useGridState(api, events, read, initial, equals?)`: reads a value from the grid for your own toolbar,
  re-reading it when one of `events` fires (once per animation frame at most) and re-rendering only
  when it changed (`shallowEqual` by default). `countRows(api)` and `shallowEqual` come with it.
- `FormatStore` (its `layout` is the grid's `LayoutController`: `apply(ops)`, `undo()`, `redo()`,
  `undoLabel`, `dirty`, `load(layout)`), plus `LayoutController`, `parseLayout`, `parseOp`, `explainOp` and
  the types `Layout`, `LayoutChange`, `Op` re-exported from `@widgetstools/grid-config`
- `ColumnSync`, `bindColumns`, `MAX_COLUMN_UPDATES_PER_SECOND`, `cellStyleOf`, `headerStyleOf`,
  `formatNumber`, `formatTick32`, and the format types `ColumnFormat`, `TextFormat`, `NumberStyle`, `CellBorder`
- Layouts: `LayoutMenu`, `LayoutSession` (on `useDataGrid().layouts`), `LayoutStore`, `applyGridState`
- The format presets: `TEMPLATES`, `TEXT_COLORS`, `FILL_COLORS`, `BORDERS`, `FONT_SIZES`, `NUMBER_STYLES`, `autoFormat`
- `ToolbarMenu`, `MenuItem`, `MenuLabel`, `MenuSeparator`: a toolbar button with a dropdown menu, for your own toolbars
- The assistant: `AssistantSettings` (the `assistant` prop), `gridContext`, `starters`, `explainFocusedRow`, `askAssistant`, and the `AssistantPanelProps` type
- `@widgetstools/datagrid/bridge`: `connectBridge`, `BRIDGE_URL` and the `LiveDraft` and `BridgeTarget` types (development only)

## Keyboard and screen readers

Every control has a name a screen reader reads out, and each panel works from the keyboard alone:

- ⌘I (Ctrl+I) opens the column sheet, ⌘K the command palette and ⌘J the assistant, while focus is in
  the grid. Every other panel (the column list, rules, saved filters, alerts, calculated columns,
  grid options) opens from the palette.
- An open panel takes focus, and Tab moves around inside it without falling out to the grid or the
  browser.
- Escape closes the panel and puts focus back on the cell it was opened from. Escape closes what is
  on top first: a tooltip, the expression editor's completions, a field's unsaved text. The next
  Escape closes the panel.
- The layout menu and its dialogs do the same, and give focus back to the Layout button.

Colours meet WCAG AA contrast (4.5:1 for text) in light and dark. `test/visual/a11y.test.tsx` holds
all of this: it opens every panel by keyboard, walks it with Tab, closes it with Escape, and runs
axe-core's WCAG 2.1 A and AA rules over it.

## Develop

From `packages/datagrid` (or the repo root with `-w @widgetstools/datagrid`):

```bash
npm run dev
```

Opens the demo (`demo/`): a trading terminal around the grid, built on the design system the way an
app would use it (Tailwind v4 with `@widgetstools/design-system/tailwind.css`, a shadcn switch, and
`useColorScheme()`). Around the 2,000-order blotter: a market header, an order book with depth bars,
market trades and a ticker tape, all simulated (`demo/market.ts`) and following the symbol of the
row you click. The pill on the grid's top edge (or the Toolbars menu in the top bar, kept in sync) shows or hides
each grid toolbar, the sun/moon button
switches light and dark (dark by default), `/` jumps to the quick filter, and the custom
"Live prices" toolbar streams price updates that flash in the grid. Put an AG Grid license key in
`packages/datagrid/.env.local` as `VITE_AG_GRID_LICENSE_KEY=...` to remove the watermark.

```bash
npm test
```

`npm test` runs two Vitest projects: `unit` (jsdom, `npm run test:unit`) and `visual`
(`npm run test:visual`), which renders the grid and the column sheet in dark and light in headless
Chromium and compares them with the reference images in `test/visual/__screenshots__/`. They catch
what unit tests can't, such as an AG Grid upgrade moving header markup or a theme change losing the
grid lines. Playwright's Chromium must be installed once (`npx playwright install chromium-headless-shell`),
or point `PLAYWRIGHT_CHROMIUM_EXECUTABLE` at another local build. After a visual change you mean to
make, run `npm run test:visual:update`, look at the new images, and commit them with the change.

The visual project also holds the performance budgets (`test/visual/budgets.test.tsx`): price
updates render no React, a layout with 60 columns and 20 rules loads in under 50 ms, and 50,000 rows
with 20 rules and 5 calculated columns scroll at 60 fps. Its files run one at a time, so the timings
have the browser to themselves.

```bash
npm run typecheck
```

```bash
npm run build
```

The build writes `dist/datagrid.js` (ES module; React and AG Grid stay external), `dist/datagrid.css`
and type declarations in `dist/types/`.

```
packages/datagrid/
├── src/
│   ├── DataGrid.tsx          The component: creates the grid, lays out head and body
│   ├── toolbars/             Toolbar pieces and the four built-in toolbars
│   ├── format.ts             Column formats: the store, inline styles, number formatter
│   ├── columns.ts            Column definitions from the layout, and binding them to the grid
│   ├── formatPresets.ts      Colors, templates and auto-format for the format toolbar
│   ├── context.ts            useDataGrid()
│   ├── useGridState.ts       Grid state hook used by the toolbars
│   ├── icons.tsx             Toolbar icons (lucide-react)
│   ├── types.ts              Public types
│   └── styles.css            Layout and toolbar styles
├── demo/                     Vite demo app (npm run dev)
└── test/                     Vitest + Testing Library tests; test/visual/ holds the screenshot tests
```
