# Grid feature comparison: PanthrUI grid and lucknow datagrid

Compared on 2026-12-04.

- **PanthrUI grid** (the reference): the feature inventory compiled from its source on branch `feature/airtable-style-customizer` (packages `grid` and `grid-react`, sections 1–13 below keep its numbering).
- **Lucknow** (ours): `packages/grid-config` (layout model, operations, expression language, options catalogue), `packages/datagrid` (the AG Grid Enterprise 36.2 wrapper: toolbars, layouts, alerts, editing, palette) and `packages/datagrid-studio` (the lazily loaded studio: column sheet, rules, alerts, calculated columns, grid options, command palette). Read from the package READMEs and checked against the source. Planned work comes from `docs/grid-studio-plan/index.html`: the phases still to build are VS Code and MCP, then Assistant and Hardening.
- **Screenshots**: all 93 PanthrUI screenshots were looked at afterwards. They change no status, and add detail to ten rows; each is described and linked under [Screenshots](#screenshots) at the end, followed by design notes.

Status words in the tables:

- **Has**: lucknow has an equivalent; the note says where.
- **Partial**: some of it exists; the note says what is missing.
- **Missing**: nothing equivalent was found in the source.
- **Different**: lucknow meets the same need another way; the note says how.
- **N/A**: tied to PanthrUI's host, data provider, permissions or agent runtime; the note says why.

## Summary

### Counts

Rows across the tables in sections 1–12 (fine-grained items, such as the 167 grid options, are grouped into a few rows):

| Status | Rows |
|---|---|
| Has | 70 |
| Partial | 60 |
| Missing | 78 |
| Different | 33 |
| N/A | 25 |
| **Total** | **266** |

Missing is the largest group mostly because whole PanthrUI modules have no counterpart yet: saved filter pills, the bulk edit bar, plus/minus and shortcuts, the edit journal, delete-row rules, and the richer cell renderers. Those six account for about 28 of the 78 Missing rows.

### Most valuable gaps for a trading grid

Ranked by how much a trader or desk would notice them:

1. **Bulk edit over a selection** (§3.3): set, add, subtract, multiply or divide many cells at once, with a preview and a confirm above a threshold. Repricing or resizing a block of orders is a daily task; lucknow edits one cell at a time.
2. **Edit journal and history window** (§8.4): every edit listed with before and after, its source, its status, and "undo to here". Lucknow has only AG Grid's undo stack, with no record of what changed.
3. **Tick flash by direction** (§5 Change flash, §12.4): green for up, red for down. It is the basic live-price cue; lucknow has AG Grid's single-colour flash and the change-arrow cell part.
4. **Excel export that keeps formats and rule colours** (§12.1): lucknow calls AG Grid's exporter with no `excelStyles` or `processCellCallback`, so number formats, sign colours and rule fills do not reach the file.
5. **Saved filter pills with live counts** (§3.1): one-click views such as "open orders" or "my book" without switching layouts.
6. **Plus/minus nudges and letter shortcuts** (§8.2, §8.3): step a price or quantity with + and −, or multiply by a bound letter. Fast adjustment on a blotter.
7. **Trading cell renderers** (§6.2): sparkline, heatmap, status and side pills, value-mapped badges, fill bar against a row field. Lucknow has a data bar, change arrow and change badge only.
8. **Value formats beyond numbers** (§3.2.3): date and time formats, any ISO currency (lucknow is USD only), accounting, ticks finer than 1/32, durations, Excel format codes.
9. **Alert delivery controls** (§7.3, §2.12): a rate limit with summaries, a global off switch, an unread bell in the toolbar. Without them a fast market floods the toasts.
10. **Rule effects beyond static style** (§7.2): flash on match, corner indicators, a value format per rule. These draw the eye to what just changed.
11. **Typed floating filters** (§3.1): `>100`, `100-150`, `Q1 2025`, `last 6 months` in the filter row.
12. **Row exclusion and delete-row rules** (§7.4, §9): keep test, cancelled or zero-quantity rows out of the book by expression, saved with the layout.
13. **Point-and-click condition builder** (§3.2.6, §7.2): lucknow rules and alerts take expressions only; the plan shows a builder that is not built.
14. **Row link across grids** (§12.9): a row click in one grid drives what another grid shows, saved with the layout.
15. **User-saved, layered format templates** (§3.2.4): save a column's look as a house template and stack templates; lucknow has nine fixed templates that replace the format.

## 1. How it fits together

| Feature | Lucknow | Notes |
|---|---|---|
| Primary toolbar | Has: Main toolbar | Title, row count, layout menu, Columns and Filters side-bar buttons, Customize, Grid options, Autosize/Fit/Reset, CSV and Excel export. |
| Toolbar switch for the bars | Partial: ToolbarSwitcher pill | A pill on the grid's top edge opens a bubble of on/off switches per toolbar. PanthrUI's switch opens inline in the toolbar strip and each bar pill shows its state ("Filters 4"). No Alt+T shortcut and no density control. |
| Filter bar | Missing | No saved filter pills (§3.1). |
| Format bar | Has: Format toolbar | See §3.2. |
| Edit bar | Different: Edit toolbar | Lucknow's Edit toolbar turns editing on and off, adds and deletes rows, and undoes cell edits. Bulk operations are missing (§3.3). |
| Grid Customizer drawer | Different: column sheet and studio panels | No single drawer with 15 tabs. Each area opens where it is used: the column sheet (⌘I or the column menu), the column list, Rules, Alerts, Calculated column and Grid options panels. |
| Banners and overlays | N/A | Feed state and historical view belong to PanthrUI's data providers. Lucknow leaves data loading to the app (AG Grid's own overlays apply). |
| Agent chrome | N/A | PanthrUI's runtime agent desk. Lucknow's plan puts agents at design time (MCP in VS Code, dev builds only) and an in-app assistant that proposes changes; neither is built. |
| What a layout saves | Partial: layout model | Lucknow saves column formats, header and cell settings, editing, groups, calculated columns, rules, alerts, grid options and AG Grid column state (order, widths, pins, visibility, sort, filters, row groups, pivot, aggregation). It does not save which toolbars show or a caption. |

## 2. The primary toolbar and the chrome around it

| Feature | Lucknow | Notes |
|---|---|---|
| Error boundary per chrome piece | Missing | No error boundaries in `datagrid` or `datagrid-studio`. |
| Props: title, host menu items, onReady, children | Partial: `DataGrid` props | `title`, `onGridReady`, `children` (a custom fifth toolbar). No host items in a ⋯ menu. |
| Rebuild in place keeps chrome state | Has: option rebuild | A creation-only grid option rebuilds the grid with rows, column state, sort, filters and selection carried over. |
| Focus back to the grid after a modal | Missing | Not found. |
| Shortcuts: customizer, palette, toolbar switch | Partial: ⌘I, ⌘K, ⌘S | ⌘I opens the column sheet, ⌘K the palette, ⌘S saves the layout. No toolbar-switch key. |
| Toolbar overflow with scrolling carets | Partial: Format toolbar only | The Format toolbar scrolls with chevrons and keeps ⋮ pinned. The main toolbar does not scroll. |
| Mark showing feed state | N/A | Feed state comes from PanthrUI's providers. |
| Editable caption, saved with the layout | Missing | The title is a prop. |
| Save button with dirty dot and tooltip | Has: layout menu | Dot on the trigger, "N unsaved changes", Save vN and Discard while dirty, ⌘S. |
| Save for everyone or a desk, with questions | Different: seed.json | Global layouts come from the repository's `seed.json` and are read-only; changes save as a new personal layout. |
| Auto-save | Different: drafts | Unsaved changes are kept per layout in IndexedDB, so a reload or switch loses nothing; saving is still explicit. |
| Layout problems chip | Missing | Only import shows schema problems. |
| Layout picker grouped by tier | Different: layout menu | Groups are Global, My layouts and Shared with me, with version numbers. |
| Find a layout box | Missing | Shown in the plan mockup, not built. |
| Rename a layout | Missing | `LayoutStore.rename` exists but no UI calls it. |
| Clone a layout | Partial: Save as a new layout… | Copies the current layout only, not any row in the list. |
| Export one layout or all; import | Has: History, import and export dialog | Import checks the schema, shows each layout's changes, and imports as a copy or a new version. |
| Share or promote a layout | Different | Export a `.gridlayout.json` file; global layouts change through the repository. |
| Reset a personal copy over a global layout | Different | Global layouts are never shadowed; a save makes a new layout. |
| Delete a layout | Has: layout menu | Asks first; versions go too. |
| Switching with unsaved changes | Different: drafts | No prompt, since the draft is kept for each layout. |
| Save as new | Has: layout menu | Name dialog. |
| Save conflicts and leave-page prompt | N/A | Layouts live in one browser's IndexedDB; drafts survive closing the tab. |
| Columns button (show/hide, search, reorder) | Partial: column list, AG side bar | The studio's column list has search, show, pin and width; AG Grid's Columns tool panel has drag and select all. No toolbar popover with "N hidden". |
| Column chooser dialog | Different: AG Grid Columns tool panel | Opened by the main toolbar's Columns button. |
| Sort and Group buttons with levels | Different: AG Grid | Header clicks, the column menu, the row group panel and the Columns tool panel; saved in layout state. |
| Colour button (style rules at a glance) | Partial: Rules panel | The panel lists rules with switches and match counts; there is no toolbar entry or "N rules" readout. |
| Quick search | Has: Quick filter toolbar | Debounced, Esc clears, not saved, shows "N of M rows" and a Clear column filters button. |
| Alerts bell with unread badge | Partial: Alerts panel › Log | A log of the latest 500 with Clear. No toolbar bell, unread count or mark read. |
| Alert toasts | Has: Toasts | Bottom right, at most 4, by severity (info 5 s, warning 8 s, critical until dismissed), with Show row and Snooze 10 min. |
| As-of date picker | N/A | Historical data comes from PanthrUI's providers. |
| Status banner | N/A | Provider and STOMP state. |
| Loading overlay | N/A | Provider-specific text; AG Grid's overlays apply. |
| Density switch | Missing | PanthrUI's density changes row height, header height, group-panel size and the cell font size together (Comfortable 13, default 11, Ultra 10.5). Lucknow has rowHeight and headerHeight as grid options but nothing that sets them, and the font, as one choice. |
| Group panel toggle | Different: grid options | `rowGroupPanelShow` in the Grid options panel. |
| Which bars show, saved with the layout | Different: app state | Visibility is the grid's UI state, reported through `onToolbarsChange` for the app to keep. |
| Command palette | Has: CommandPalette (⌘K) | See §11 and "Where lucknow goes further". |
| Palette: open layout X | Missing | The palette saves and discards the layout but does not open one by name. |
| Palette and menu: theme switch | Different: `colorScheme` prop | The grid follows the page's `dark` class or a forced scheme; no menu item. |
| Export to Excel | Has: Main toolbar, palette | AG Grid's exporter; see §12.1 for what it leaves out. |
| Reset grid to defaults | Partial | Reset column state (main toolbar), Reset column (sheet), Discard (layout menu). No single reset of every module. |
| Grid info | Missing | |
| Agent strip and activity window | N/A | Runtime agents; see §1. |

## 3. The secondary bars: Filters, Format, Edit

### 3.1 Filter bar

| Feature | Lucknow | Notes |
|---|---|---|
| Saved filter pills | Missing | |
| Live row count per pill | Missing | The quick filter toolbar counts shown rows overall. |
| Capture current filter as a pill | Missing | Column filters are saved with the layout's state. |
| Pill editor (rename, delete, JSON model) | Missing | |
| Clear all filters | Partial: Quick filter toolbar | "Clear column filters" appears while column filters are set. |
| Float or dock the bar | Missing | |
| Typeable floating filters with their own syntax | Partial: AG Grid floating filters | AG Grid's own floating filters can be turned on through options (`defaultColDef` JSON). No `>100`, `100-150`, comma lists or relative dates. |
| Date parsing (`Q1 2025`, `last 6 months`, US/EU) | Missing | |

### 3.2 Format bar

| Feature | Lucknow | Notes |
|---|---|---|
| Target: focused cell, header, or range | Has: Format toolbar | Works on every column of the selected ranges, else the focused cell's column. |
| Cells / Headers switch | Has: Format toolbar | |
| Selected / All scope with a base layer | Partial: ⋮ More › Copy format to all columns | Copies a format; there is no all-columns layer that every column inherits. |
| Bold, italic, underline | Has: Format toolbar | |
| Alignment | Has: Format toolbar | Left, center, right. |
| Font size | Has: Format toolbar | 9–20 px in the toolbar; the schema takes 6–72. |
| Text and fill colour menus | Has: Format toolbar, column sheet | Token swatches that follow light and dark; the sheet also takes any CSS color. |
| Dark/light colour pairs, opacity slider | Different: design tokens | Token colours adapt to the scheme; a custom colour is a single CSS value, so it does not change with the scheme. |
| Cell borders | Has: Format toolbar, column sheet › Cells | Sides, 1–3 px, solid/dashed/dotted, any colour. |
| Quick value-format buttons by kind | Partial: $ · % · # | Number columns only (USD currency, percent, thousands). No date, text or boolean buttons. |
| Number format catalogue | Partial: number format menu | General, number, currency (USD), percent, basis points, scientific, Bond 32nds, K/M/B scale, parentheses, sign colours, prefix and suffix. No accounting, fractions, leading zeros, arrows, traffic lights, 1/64–1/256 ticks or durations. |
| Any ISO 4217 currency | Missing | Currency is hard-coded to USD in `formatNumber`. |
| Date, date-time and time formats | Missing | No date formatting in the layout format. |
| Text formats | Partial: column sheet › letter case | Upper, lower, capitalize as style. No trim, truncate, quoted or prefixed text. |
| Boolean formats | Missing | |
| Custom Excel format code or `=expression` | Missing | A calculated column with `TEXT()` comes closest. |
| Decimals stepper | Has: Format toolbar | Fewer and more decimals. |
| Dates select for all columns | Missing | |
| Templates | Partial: Templates menu, sheet presets | Nine built-in trading templates (Price, Quantity, Notional, P&L, Change %, Spread, Bond price, Highlight, Subtle). A template replaces the format; no user-saved, renamed, updated or layered templates. |
| Auto format | Partial: Auto | Reads the data (numeric columns right-aligned with their decimals and separators). Does not recognise field names such as price, yield or notional. |
| Conditional style quick builder | Partial: Rules panel, Color by sign | Rules take an expression; no point-and-click builder (planned). "Color by sign" is one click. |
| Calculated column quick add | Has: column menu › Add calculated column… | With a preview of the first rows. |
| Column ▾ mini inspector | Partial: Column button | Opens AG Grid's column menu (pin, size, sort, group). Filter type, aggregation and sortable/resizable per column are not in the studio. |
| Readout with a formatted sample | Missing | The toolbar shows a count of selected columns and the first one's name. |
| Clear selected or all | Has: ⋮ More | Clear format, clear header format, clear all formats; undoable. |
| Undo and redo of formatting | Has: Format toolbar | Labels name the change ("Undo “Price and Qty: bold”"). |
| Cell editor menu in the bar | Different: column sheet › Editing | |
| Pop out the format bar | Missing | |
| What a column format can hold | Partial: `ColumnFormat` | Has bold, italic, underline, align, size, colours, borders, header style, plus font family, weight and letter case. No vertical alignment and no ×100 / ×10 000 scale. |

### 3.3 Edit bar

| Feature | Lucknow | Notes |
|---|---|---|
| Messages when editing is not allowed | N/A | Permissions and write hooks are PanthrUI's host and provider. |
| Selection chip ("N cells in Price") | Missing | |
| Set to / add / subtract / multiply / divide over a selection | Missing | |
| k / M / B shorthand in the value | Missing | |
| Existing values list for text columns | Missing | |
| Live apply plan, preview, confirm above a threshold | Missing | |
| Partial-apply message listing locked cells | Missing | |
| Keys ▾ reference | Missing | |
| Undo and redo with a history count | Partial: Edit toolbar | Undo and Redo through AG Grid's cell-edit stack; no count, no history window. |

## 4. The Grid Customizer (drawer)

| Feature | Lucknow | Notes |
|---|---|---|
| Open by command, menus, palette, keyboard | Different: column sheet | Customize column… in the column menu, the Customize button, ⌘I, the palette. Grid options open from their toolbar button. |
| Pop out into its own window | Missing | |
| Escape handling | Has: studio | Escape in a text field puts the text back; elsewhere it closes the sheet. |
| Unsaved-changes count | Has: sheet footer, layout menu | The footer counts the column's changes and lists them by area. |
| Help panel button | Partial | See §10. |
| Groups and tabs menubar | Different | Cells, Header and Editing tabs per column; separate panels for the column list, rules, alerts, calculated columns and grid options. |
| Panels load on first open; error boundary per panel | Partial | The whole studio loads on first open; no error boundaries. |
| Single-column mode ("Edit column…") | Has: column sheet | One column at a time; clicking a cell in another column switches it. PanthrUI's header menu has five entries into it (Edit column…, Column settings…, Format column…, Style rules…, Calculated columns…); lucknow's has Customize column…, Add calculated column…, Rules… and Alerts…, but no "Format column…" that points the Format toolbar at the column. |
| Applies at once; Discard and Save | Has | Every control applies to the grid at once as a draft. Save and Discard live on the layout menu rather than the sheet footer. |
| Shared building blocks (rails, reset per field, number fields, expression bands) | Has: studio composites | `StudioShell`, `FieldRow` with reset, `CommitInput`, `ExprField`, `OrderedList`, `ColorField`, `BorderEditor`. |

## 5. Options › Grid Options

PanthrUI hand-curates 167 options in 19 task sections. Lucknow generates its catalogue from AG Grid's own type declarations: 337 current options for 36.2, grouped by AG Grid module, each with AG Grid's description, its default and a control by type.

| Feature | Lucknow | Notes |
|---|---|---|
| Coverage of AG Grid options | Different: generated catalogue | Every current option, not a curated subset. Options that take a function or component say they are set in code. |
| Plain-language labels and task sections | Different | Lucknow shows AG Grid's names and descriptions, grouped by module, with a Most used view. |
| Search, Modified filter | Has: Grid options panel | Search by any words; All / Changed / Most used. |
| Reset all, changed counts per section | Partial | A reset per option; no reset-all and no per-section counts. |
| Options that apply only at creation | Different: rebuild with state | PanthrUI waits for a reload. Lucknow asks, then rebuilds the grid carrying rows, column state, sort, filters and selection. |
| Locked or owned-elsewhere options | Partial | Options the app or layout owns (`rowData`, `columnDefs`, …) are refused; no tree-book or edit-history locks, since those modules do not exist. |
| Grid editable master switch | Has: Edit toolbar › Editing on/off | Sets `defaultColDef.editable`; a column's own setting still wins. |
| Editing, selection, sorting, tooltips, side bar, clipboard and fill, grouping, pivot, pagination, master/detail, advanced | Has: Grid options panel | Each AG Grid option in these areas is there; object-valued ones (`rowSelection`, `sideBar`, `statusBar`, `cellSelection`) are edited as JSON. |
| Status bar panels | Partial: `statusBar` as JSON | No per-panel controls. PanthrUI places each of five panels (filtered of total, filtered, total, selected, aggregation) Off / Left / Centre / Right, and picks Sum / Avg / Min / Max / Count with checkboxes. |
| Default column settings | Partial: `defaultColDef` as JSON | `defaultColDef` is marked as managed by the grid; per-key switches are not offered. |
| Density | Missing | `rowHeight` and `headerHeight` instead. |
| Change flash by direction | Partial: `enableCellChangeFlash`, flash durations | AG Grid's one-colour flash; no up and down colours (§12.4). |
| Export settings (file name with `{date}`, sheet, frozen header, keep formatting) | Partial | `exportFileName` prop; `defaultExcelExportParams` and `defaultCsvExportParams` as JSON. No `{date}` token or keep-formatting switch. |
| PDF export settings | Partial: catalogue only | `defaultPdfExportParams` is in the catalogue (AG Grid 36 ships a PDF exporter), but no toolbar or palette action exports PDF. |
| Theme colours, each with dark and light values (row hover, selection, range fill and border, flash, tick up/down, zebra, pinned row, header, grid lines, column hover) | Missing | The theme comes from the design system; the plan's `theme.setParam` operation is not built. |
| `getRowHeight` and other expression options | Different | Lucknow goes further: `getRowHeight` takes an expression. |

## 6. Columns › Column Settings, Column Groups, Calculated Columns

### 6.1 Column Settings

| Feature | Lucknow | Notes |
|---|---|---|
| Column rail with search and changed marks | Has: column list ("All columns") | Under each group, with search, show, pin and width. |
| Previous / Next through columns | Partial | The sheet header picks the column, and clicking a cell switches it; no arrows. In PanthrUI the arrows exist only in single-column mode (Edit column…), not in the rail view. |
| Header name, tooltip | Has: column sheet › Header | Plus an icon before or after the label and the order of header parts. |
| Width, pinned, hidden | Has: column list | Column state, saved with the layout. |
| Sortable, resizable per column | Missing | Only through `defaultColDef` or the app's column definitions. |
| Editable per column | Has: column sheet › Editing | Never, Always, or When… a condition, with a count of rows it allows now. |
| Value format | Has: column sheet › Cells | Number style, decimals, separators, scale, negatives, prefix and suffix; numeric columns only. |
| Scale ×100 / ×10 000 | Missing | |
| Currency by ISO code | Missing | USD only. |
| Cell renderer choice | Partial: cell parts | Change arrow, value, data bar and change badge, reorderable. See §6.2. |
| Templates on the column | Partial: sheet header presets | Applies a built-in template; no list of applied templates. |
| Cell style | Has: column sheet › Cells | |
| Header style | Has: column sheet › Header | Text, fill, alignment, borders. |
| Filter tab (kind, floating filter, buttons, debounce, set filter options, multi filter) | Missing | Filters follow the app's column definitions and `defaultColDef`. |
| Group and totals (row group, value, aggregation, pivot) | Different: AG Grid Columns tool panel and column menu | Saved in layout state (`rowGroup`, `pivot`, `aggregation`). |
| Cell editor kinds | Partial: column sheet › Editing | Text (max length), number (lowest, highest, step), date, list of choices, checkbox. No rich select, large text, number precision or date limits. |
| Editor options from a column's distinct values or an app store | Missing | A fixed list only. |
| Column header menu items | Has: column menu | Customize column…, Add calculated column…, Edit formula…, Rules…, Alerts…, Group columns…, Customize group…, Ungroup. |
| Cell right-click menu items | Missing | Lucknow adds items to the column menu only. |
| Edit the column as JSON | Different | Lucknow goes further: ⋯ › Edit as JSON in the sheet. |

### 6.2 Cell renderers

| Feature | Lucknow | Notes |
|---|---|---|
| Pill (value-mapped colours) | Missing | Rules can colour cells by value, without the pill shape. |
| Heatmap (min/mid/max colours) | Missing | |
| Percent bar | Partial: data bar cell part | Scaled to the column's largest absolute value; no fixed max, row-field max or label choice. |
| Trend arrow | Partial: change arrow cell part | Shows the direction of the last change; no threshold, colours or delta setting. |
| Sparkline | Missing | AG Grid Enterprise's sparkline renderer can be set in code; nothing in the studio. |
| Allocation bar | Missing | |
| Multi-line, icon + text, time since | Missing | Header icons only; `AGE()` in a calculated column gives elapsed time as a number. |
| Country flag, rating delta | Missing | |
| Built-in trading renderers (side, status badge, coloured value, P&L in K, ticker) | Partial: formats and rules | Sign colours, K/M/B scale and rules give similar results; there are no named renderers. |
| Icon from a format code | Missing | |

### 6.3 Style editor

| Feature | Lucknow | Notes |
|---|---|---|
| Bold, italic, underline | Has: `StyleFields` | |
| Strikethrough | Missing | PanthrUI has it on rule styles only, not on the column style. |
| Vertical alignment | Missing | PanthrUI has it on the column style only, not on rule styles. |
| Horizontal alignment | Partial | Left, center, right; no justify. PanthrUI has justify on rule styles only. |
| Size and weight | Has | Size, plus medium, semibold or bold. |
| Text and fill colour | Has: `ColorField` | Token swatches, or any CSS color. |
| Borders | Has: `BorderEditor` | Per side, width, style, colour. |

### 6.4 Column Groups

| Feature | Lucknow | Notes |
|---|---|---|
| Nested groups (subgroups) | Missing | A group wraps top-level columns only. |
| New and delete group | Has: column list, Format toolbar › Group, column menu | Select columns and press Group; Ungroup in the list, footer and menus. |
| Move a group among siblings | Different | A group sits where its first column is; moving columns moves it. |
| Open by default | Missing | Groups always start open. |
| Marry children | Has: Keep together | |
| Column shows always, when open, when closed | Has: group editor › Columns | |
| Group header style | Has: group editor › Header | Text, fill, borders and alignment (PanthrUI has no alignment). |

### 6.5 Calculated Columns

| Feature | Lucknow | Notes |
|---|---|---|
| A list of all calculated columns | Missing | Each is reached from its column ("Edit formula…"). |
| New column form: name, expression, after | Has: Add calculated column | With the result type and values for the first rows before adding. |
| Value formatter | Has: column sheet | Formatted like any column. |
| Pinned and group total | Different: column list, AG Grid aggregation | |
| Data type | Different | Inferred by the type checker. |
| Server-side tiers (engine or grid) | N/A | PanthrUI's hub. |
| Error values | Has | `#DIV/0!`, `#VALUE!`, `#N/A`, `#NUM!`; a cycle between columns is an error in the editor. |
| Previous values on client-side columns | Different | PanthrUI refuses them; lucknow supports `PREV`, `CHANGE`, `PCT_CHANGE`. |
| OFFSET and per-tick refresh | Partial | No `OFFSET`; aggregates refresh by delta on every transaction. |

### 6.6 Expression editor

| Feature | Lucknow | Notes |
|---|---|---|
| CodeMirror with column and function completion, lint as you type | Has: `ExpressionEditor` | Fixes offered for unknown columns ("did you mean"). |
| Keycaps and a palette of columns and functions | Missing | |
| Full editor in a dialog | Missing | |
| Help panel (F1) | Partial | Signature and one line of help in completion; no reference panel. |
| Drafts kept across tabs and pop-outs | Partial: `ExprField` | Apply or ⌘Enter once it checks, with Revert. I did not find drafts kept when the panel changes. |
| Empty expression refused | Has | The schema needs at least one character. |

### 6.7 Expression language

| Feature | Lucknow | Notes |
|---|---|---|
| Column references `[field]` | Has | By name; `[@Name]` is this row inside an aggregate. |
| Bare names and the cell's own `value` | Missing | A cells rule applies one condition to its target columns. |
| Previous values (`[col.old]`, `PREV`) | Has | `PREV`, plus `CHANGE`, `PCT_CHANGE`, `UPDATED_WITHIN`. |
| App data references `{{provider.key}}` | Missing | No way to read app-level values such as a limit. |
| Operators, ternary, IN, BETWEEN | Different | `IF` instead of `?:`; IN, BETWEEN and LIKE; `^` and `&`; literals `2%` and `5m`. |
| Logical, math, text, date functions | Partial | No COALESCE, ISNULL, LOG, EXP, NEAR, TITLE, CAMEL, REPLACE, STARTS_WITH, REGEX_MATCH, DATE_ADD or IS_WEEKDAY. Lucknow has LEFT, RIGHT, MID, FIND, TEXT, HOUR, AGE that PanthrUI lacks. |
| Lookup `OFFSET` | Missing | |
| Column aggregates | Has | SUM, AVERAGE, COUNT, MIN, MAX, MEDIAN, STDEV, plus PERCENTILE, RANK and the …IF/…IFS family, over BOOK or VISIBLE. |
| Limits on text and work per evaluation | Partial | Expressions up to 4,000 characters; I did not find a work budget per evaluation. |

## 7. Rules › All rules, Style Rules, Alerts, Delete Row Rules, Editing Rules

| Feature | Lucknow | Notes |
|---|---|---|
| All rules page with kind filters | Missing | Rules and alerts are separate panels. |
| New rule ▾ by kind | Partial | Each panel has its own New. |
| Style rule list with switches | Has: Rules panel | Checked top to bottom; Alt+↑/↓ to reorder; rows matched now. |
| Numeric priority | Different: list order | The first matching rule wins. |
| Clone a rule | Missing | |
| Delete a rule | Has: Rules panel | |
| Live match count | Has: Rules panel | "matches 214 of 2,000 rows" as you type. |
| Scope: cell or row | Has | Plus header rules that read aggregates. |
| Stop if true | Has: Stop checking later rules | |
| Target columns | Has | |
| Rule style | Partial: `StyleFields` | Same gaps as §6.3. |
| Flash on match (one shot or pulse) | Missing | |
| Corner indicator icons | Missing | |
| Value format per rule | Missing | |
| Animate value | Missing | |
| Condition builder (column, operator, value) | Missing | Expressions only; the plan shows a builder. |
| Server-side counts | N/A | PanthrUI's hub. |
| Alert list with clone and delete | Partial: Alerts panel | Delete and switch; no clone. |
| Global alert settings (off switch, history size, mode (Realtime / Throttled / Paused), default debounce, max per second, channels) | Partial | Per-alert switch, a fixed log of 500, a 30 s default quiet period, and a 2 ms per-frame budget. No global switch or pause, rate limit or channel switches. |
| Severity | Partial | Info, warning, critical; no success. |
| Delta trigger (percent, absolute, direction) | Different: expression | `ABS(PCT_CHANGE([Price])) >= 2%`. |
| Expression trigger, firing on the edge | Has | Fires when the condition turns true; nothing fires for what was already true. |
| Fire only on changes to chosen columns | Partial | Row alerts check rows that changed; `UPDATED_WITHIN` narrows to a column. |
| Row added or removed trigger | Missing | |
| Message placeholders | Has | `{Column}` and `{EXPRESSION:+0.0%}` with formats. |
| Channels: toast, badge, OpenFin | Partial | Toast and the app's `onAlert` (for sound or desktop). No badge; OpenFin is host-specific. |
| Debounce per rule and row | Has: quiet period | Default 30 s, per row for row alerts. |
| Rate limit, summaries, coalescing, delivery counts | Missing | |
| Baselines (nothing fires on load) | Has | New `rowData` and changed alerts only note the current state. |
| Delete row rules | Missing | |
| Editing rules per column | Has: column sheet › Editing | When… a condition. |
| Editing rules for the whole row | Partial | Set the condition on each column. |
| Warning level for editing | Different: checks | Checks on a new value: Block keeps the editor open with a message, Warn lets it in and shows a toast. |
| Checks before every edit (access, historical, feed) | N/A | PanthrUI's permissions and providers. |

## 8. Editing › Edit Bar, Plus / Minus, Shortcuts, Edit History

| Feature | Lucknow | Notes |
|---|---|---|
| Smart Edit settings (step, shorthand, operations, confirm threshold, preview) | Missing | |
| Bulk Update settings (distinct values, threshold) | Missing | |
| How a bulk edit is classed and refused | Missing | |
| Plus / minus keys and nudge rules | Missing | |
| Letter-key shortcuts | Missing | |
| Edit History settings and record sources | Missing | |
| History monitor (table, undo to here, stuck banner) | Missing | `IS_EDITED()` marks edited rows for rules. |
| One undo stack for every edit | Partial: AG Grid undo | Cell edits, paste and fill go through AG Grid's stack; format changes have a separate stack. |
| Who may edit | N/A | PanthrUI's `data.edit` permission. |
| Journal: pending until the provider acknowledges, unwind on rejection | N/A | Depends on PanthrUI's providers. `readOnlyEdit` is available as a grid option. |
| Cells refused before writing (pinned, total, group, computed) | Partial: AG Grid | AG Grid refuses group and computed cells; no journal checks. |
| Paste, fill and clear as one undo entry | Has: AG Grid | |
| Format-aware paste parsing | Missing | AG Grid's default paste. |
| Ctrl+Z and Ctrl+Y on the grid | Has: AG Grid | |

## 9. Host › Custom Settings

| Feature | Lucknow | Notes |
|---|---|---|
| Toolbar date picker settings | N/A | PanthrUI's AppData and historical providers. |
| Data provider choice and reload | N/A | Lucknow leaves data to the app through the grid API. |
| Event callbacks chosen per event | Different: props and the grid API | `onGridReady`, `onAlert`, `onToolbarsChange`; the app adds AG Grid listeners itself. |
| Row exclusion by expression | Missing | |

## 10. Help panel

| Feature | Lucknow | Notes |
|---|---|---|
| In-app cookbook (formats, expressions, walkthrough, emoji gallery) | Partial | Function help in completion and the README and tutorial in the repository; no help in the app. |

## 11. Command catalogue

| Feature | Lucknow | Notes |
|---|---|---|
| Every action is a registered command with a schema | Partial: layout operations | Every layout change is an operation with a zod schema, an `explain` and an undo label. View actions (sort, search, export, autosize) are plain functions. |
| Risk levels and asking the person | Different | Rebuilds and deletions ask in the UI; the plan has MCP dry runs and drafts with Apply and Reject, not built. |
| Agent allow-list, grants, scopes, row budget | N/A | Runtime agents; lucknow's planned MCP is dev-only. |
| Read commands (`*.list`, `*.get`, `options.describe`) | Partial | The layout is plain JSON on `LayoutController`; `describeOption` and `searchOptions` exist. No read API for agents yet (planned `get_layout`, `search_options`). |
| Layout commands (save, load, delete, import, export) | Has: `LayoutSession` | Plus restore a version and set the default. Rename and promote are missing (see §2). |
| Data and config commands | N/A | PanthrUI's runtime and host configuration. |

## 12. Grid-level behaviours

| Feature | Lucknow | Notes |
|---|---|---|
| Excel export with formats, paint and group outline | Partial: AG Grid exporter | No `excelStyles` or `processCellCallback`, so layout formats and rule colours do not reach the file. AG Grid's own row-group outline applies. |
| CSV export with formula-injection guard | Partial: AG Grid exporter | AG Grid's CSV; lucknow adds no guard of its own. |
| Export the whole book on a server-side grid | N/A | PanthrUI's hub. |
| Tick flash by direction | Partial | AG Grid's flash, plus the change arrow and change badge cell parts. |
| Row updates without React renders | Has | Toolbars read the grid at most once a frame and only re-render on change; the app streams with `applyTransactionAsync`. |
| Hold ticks while scrolling | Missing | Left to the app. |
| Server-side and client-side in one component | N/A | Provider switching is PanthrUI's. |
| Tree books | N/A | Provider-specific; `treeData` is a grid option. |
| Server-side status bar | N/A | PanthrUI's hub. |
| Row link across windows | Missing | The demo follows the clicked row's symbol in app code; nothing is saved with the layout. |
| App data `{{provider.key}}` | Missing | See §6.7. |
| Read-only and view-as | N/A | PanthrUI's identity service. |
| Agents | N/A | See §1. |
| Built-in read-only layouts | Has: global layouts from `seed.json` | Saving one makes a new layout. |
| Provider switching | N/A | |

## 13. Known gaps in PanthrUI

PanthrUI's §13 lists defects found while compiling its inventory, not features, so it has no table here. Two touch lucknow's design: lucknow's reset buttons work per field and per column rather than per module, and its text fields change the layout on Enter or blur rather than on every keystroke.

## Where lucknow goes further

Features PanthrUI's inventory does not list:

- **Versioned layouts.** Every save is a version; History shows each version's changes against the draft and Restore makes it the draft again. Drafts are kept per layout in IndexedDB, so a reload or switch loses nothing.
- **Import with a change preview.** An imported file is checked against the schema and each layout's changes are listed before anything is written; it comes in as a copy or a new version.
- **Grids that boot from `seed.json`.** Columns, grid options, global layouts and the default layout can all come from the seed, with `seedVersion` to replace global layouts on deploy.
- **Typed operations with readable undo.** Every change is a zod-checked operation with `explain`, so undo, history and import read "Price and Qty: bold, 2 decimals". The same schemas export as JSON Schema for files, MCP and the assistant.
- **Every AG Grid option.** 337 options generated from AG Grid's types, kept current with `npm run gen:options`; creation-only options rebuild the grid with its state after a confirmation instead of waiting for a reload.
- **Expression-valued options.** `getRowHeight` takes an expression such as `IF([Qty] > 3000, 36, 28)`.
- **A richer expression language.** Book or VISIBLE scope on aggregates, conditional aggregates (SUMIF, COUNTIFS, MAXIFS…), PERCENTILE and RANK, `[@Name]`, change functions (CHANGE, PCT_CHANGE, UPDATED_WITHIN), row functions (IS_SELECTED, IS_EDITED, ROW_INDEX), LIKE, and literals such as `2%` and `5m`. Types are checked with "did you mean" fixes.
- **An incremental aggregate engine.** Aggregates update by delta per transaction (20 rules and 5 calculated columns over 50,000 rows: about 1 ms for a 500-row update), and only the cells that read a changed aggregate refresh.
- **Calculated columns that use each other,** with cycles caught in the editor and a preview of the first rows' values and the result type before the column is added.
- **Header rules.** A rule can style headers from an aggregate condition (for example, a gross limit).
- **Book alerts.** Alerts on aggregates over the whole book, not only on rows.
- **Alert extras.** Expression placeholders with formats in messages (`{PCT_CHANGE([Price]):+0.0%}`), Test now with today's values, Show row and Snooze 10 min on toasts, flash row, and a 2 ms per-frame budget that spreads a burst over frames.
- **Checks on new values.** A condition reads the row as it would be after the edit; Block keeps the editor open with the message, Warn lets the value in with a toast. The Editing tab shows how many rows an editable condition allows now.
- **Cell and header parts.** Reorderable change arrow, data bar and change badge around the value; header parts (label, sort, filter, menu) in any order and a header icon.
- **Format painter,** copy format to all columns, and an undo notice after changes to many columns.
- **More text styling.** Monospace font, medium and semibold weights, letter case, and any CSS colour (checked so it cannot load a resource).
- **Group from a selection.** Select cells across columns and press Group on the Format toolbar; group headers take alignment.
- **Edit toolbar row actions.** Turn editing on and off for the grid, add a row (with `newRow()`), delete selected rows.
- **Column sizing actions.** Autosize, Fit and Reset column state on the main toolbar and in the palette.
- **Palette as a control surface.** Every column setting for every column is a "Do it now" action ("Bold Price", "Format Px as currency"), next to undo and redo with their labels.
- **Edit a column as JSON** in the sheet, checked against the schema.
- **A custom toolbar slot** with exported toolbar parts, `useDataGrid()` and `useGridState()` for app toolbars that read the grid without re-rendering on ticks.
- **Per-grid colour scheme** (`colorScheme`), following the page's `dark` class by default.
- **Visual snapshot tests** of the grid and column sheet in dark and light, and a lazily loaded studio that apps without customization never download.

## Screenshots
All 93 PanthrUI screenshots from [sframe's docs/screenshots](https://github.com/widgetstools/sframe/tree/main/docs/screenshots), each with what it shows and lucknow's counterpart. They confirm the statuses above; the notes they changed are already in the tables. Two file names don't match their content: `07-alerts-settings.png` shows the global alert settings collapsed and `07-alerts.png` shows them expanded.

### Primary toolbar and chrome (00–02, 11)

- [`00-openfin-window.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/00-openfin-window.png) (§1, §2.1): an OpenFin workspace window with two docked grids as tabs, "Positions" (wide) and "Trades" (narrow). Positions shows the full stack: primary toolbar, the Filters bar (4 coloured pills with counts, such as "instrumentType: ABS 618" and "productFamily: Corporate 9,886"), the Format bar in Headers mode, the Edit bar, the "Drag here to set row groups" panel, floating filters (Family filtered to "Corpora"), AG side-bar tabs (Columns, Filters) and the status line "Rows: 9,886 of 20,000 Total Rows: 20,000". In the narrow Trades grid the toolbar shrinks to Default, Columns, Sort, Group and a › caret, with gear and ⋮ pinned at the end. Lucknow: none (no docking host); `DataGrid` with its toolbars is the counterpart.
- [`01-overview-light.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/01-overview-light.png) (§1): the same Positions grid in the light theme, with Filters, Format (Cells mode), Edit and group panel all shown. A few Mkt Value cells have soft green or red fills (change flash). Lucknow: `colorScheme` prop / page `dark` class; main, format, quick filter and edit toolbars in `packages/datagrid/src/toolbars/`.
- [`01-overview.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/01-overview.png) (§1): the same view in the dark theme. Toolbar left to right: Default ▾, save icon "for everyone" with an amber dot, Columns, "Sort Family ↑" (tinted), Group, "Colour 1 rule" (tinted), then search, bell, "Dec 04, 2026", ⌘, gear, ⋮. No mark and no caption, since the caption is hidden. Lucknow: `MainToolbar.tsx`.
- [`02-agent-activity.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-agent-activity.png) (§2.20): the Agent activity window. It has an amber note on where the audit is kept, a Read-only mode switch, "Ask before anything that changes what you see or what is saved (always on)" with a lock, "CONNECTED · 0", a "No relay: start one and pair…" hint, Activity / Permissions / Audit log tabs ("Nothing yet."), and an Export audit log button in the footer. Lucknow: none (N/A).
- [`02-as-of-picker.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-as-of-picker.png) (§2.14): the date button "Dec 04, 2026" is tinted while open, over a "December 2026" calendar with ‹ › arrows and Mon–Sun columns. The 4th is boxed, every later day is greyed, and there is a muted "Today" link at the bottom right. Lucknow: none (N/A).
- [`02-caption.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-caption.png) (§2.3–2.4): the caption is shown. The PanthrUI swoosh mark and "Positions" sit at the far left, then a divider, then the layout picker. The rest of the toolbar is unchanged. A collapsed switch pill tab shows at the top centre. Lucknow: `title` prop only (not editable).
- [`02-colour-button.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-colour-button.png) (§2.10): the "Colour 1 rule" popover. One row has an on switch, "New rule" with `[ticker] != null` under it in monospace, "1 column" and an "Aa" swatch. The footer reads "1 of 1 on" and "Edit rules…". Lucknow: Rules panel in `datagrid-studio/src/RulesPanel.tsx` (no toolbar entry).
- [`02-column-chooser.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-column-chooser.png) (§2.8): the "Select columns" modal, with the help line "Move columns between Available and Visible. Drag to reorder… Alt+↑ / Alt+↓". It has two panes, AVAILABLE 0 and VISIBLE 53, each with a search box. Visible rows have drag grips. The › » ‹ « buttons sit between the panes (› and ‹ disabled), and Cancel / Apply (primary blue) at the bottom. Lucknow: AG Grid Columns tool panel.
- [`02-columns-button.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-columns-button.png) (§2.7): the Columns popover. A "Find a column" box sits above rows that each have a blue toggle switch at the left, the header name and a ⠿ grip at the right. The list scrolls. The footer has Hide all, Show all (disabled, since all are shown) and "Full chooser…". Lucknow: the studio column list (`ColumnTree.tsx`) and the AG side bar; no toolbar popover.
- [`02-command-palette-search.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-command-palette-search.png) (§2.18): the palette with "format" typed. Results are two-column rows, a muted group ("Toolbars", "Columns") and the label ("Hide the Format bar", "Format: Position", "Format: CUSIP"…). The first is highlighted, and the footer hints "↑↓ choose · ↵ run · Esc close". Lucknow: `datagrid-studio/src/CommandPalette.tsx`.
- [`02-command-palette.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-command-palette.png) (§2.18): the empty palette with the placeholder "A toolbar, a tab, a column, a layout…". It lists Toolbars (Hide the Filters/Format/Edit bar, Show the caption) and then Customize (Open Grid Options, Column Settings, Column Groups, Calculated Columns, All rules, Style Rules, Alerts…). Lucknow: `CommandPalette.tsx` (groups "Do it now", "Open", "Grid option").
- [`02-density-comfortable.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-density-comfortable.png) (§2.17): Comfortable density. Rows are about 32px, headers taller and the group-panel text bigger, so text truncates ("Credit Tradi…"). The Format bar's font-size box reads **13** (it reads 11 at the default density). Lucknow: none (rowHeight/headerHeight are grid options).
- [`02-density-ultra.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-density-ultra.png) (§2.17): Ultra density. Rows are about 22px, the header and filter row are tighter, and the font-size box reads **10.5**. About 31 rows fit against about 21 at Comfortable. Lucknow: none.
- [`02-grid-info.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-grid-info.png) (§2.19): a small "Grid info" modal with two key/value rows in monospace (gridId "positions:p-mvwcpemi-1", layout "Default") and a focused × button. Lucknow: none.
- [`02-group-button.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-group-button.png) (§2.9): the Group popover when it is empty. It reads "No group yet. Pick a column to group the rows by." above a "+ Pick a column ▾" select, with Clear (disabled) at the right. Lucknow: AG row group panel / column menu.
- [`02-grouped-rows.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-grouped-rows.png) (§2.9): grouped by Book. The button reads "Group Book" (tinted), the group panel shows a "⠿ Book ×" chip, and an auto "Group" column lists "PROP (1994)", "FLOW (1994)" and so on, collapsed. Lucknow: AG row grouping with `rowGroupPanelShow`.
- [`02-layout-picker.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-layout-picker.png) (§2.6): the layout panel. The header reads "Layouts 2" and "Save sets what everyone starts from". The rows are "✓ Default" (in an inline rename input, focused) with an amber dot and a "🌐 System" pill, then "Desk standard" with "🌐 System". Under "Save current view as a new layout" are a "New layout name…" field and a disabled "+ Save as new for everyone", and the footer has Export and Import. Lucknow: `packages/datagrid/src/layouts/LayoutMenu.tsx`.
- [`02-more-menu.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-more-menu.png) (§2.19): the ⋮ menu: Columns…, Export to Excel, Customize grid…, "Reset grid to defaults…" (in red), FROM THE HOST APP › Agent activity, Show caption, Light theme, Grid info. Lucknow: no ⋯ menu; these actions are spread across `MainToolbar.tsx` buttons and the palette.
- [`02-search.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-search.png) (§2.11): the search box holds "AAPL" with an × clear, tinted blue while active. The status line drops to "Rows: 379 of 20,000", and the toolbar shows no count of its own. Lucknow: `QuickFilterToolbar.tsx` (shows "N of M rows").
- [`02-sort-button.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-sort-button.png) (§2.9): the Sort popover. The row is "By [Family ▾] [↑] [🗑]", with "+ Add a level ▾" and Clear below it. Lucknow: AG header and column-menu sort.
- [`02-toolbar-switch.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/02-toolbar-switch.png) (§2.17): the switch is pinned open inside the toolbar, between Colour and search. It holds three icon-only density buttons (the middle one is active), then pills for "Filters 4" (with a count badge), Format, "Group panel" and Edit, each tinted when on. The search box is pushed right, and a › overflow caret appears before the gear and ⋮. Lucknow: `packages/datagrid/src/toolbars/ToolbarSwitcher.tsx` (a bubble from a pill; Main/Format/Filter/Edit/Custom switches; no density).
- [`11-layout-picker-unsaved.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/11-layout-picker-unsaved.png) (§2.5–2.6, unsaved): the same layout panel while dirty. The amber dot is on the Default row and on the toolbar's "for everyone" save button, and four Book cells are selected in the grid behind. The panel shows no Save/Discard actions; Save stays on the toolbar button. Lucknow: `LayoutMenu.tsx:73` (dot on the trigger) and `:124-137` (Save/Discard shown while dirty).
- [`11-toolbar-unsaved.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/11-toolbar-unsaved.png) (§2.5, unsaved): the toolbar alone while dirty. A save icon with "for everyone" and an amber dot sits next to the "Default" picker, which has a focus ring. Nothing else marks the dirty state, and there is no change count. Lucknow: `LayoutMenu.tsx:60` ("N unsaved changes" status) plus the dot.

### Filter, Format and Edit bars, customizer, editing (03, 04, 08)

- [`03-edit-bar-editable.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-edit-bar-editable.png) (§3.3) — Edit bar row under the Format bar: "Select editable cells" chip with a › caret, a segmented op group (= + − × ÷, + active), a "+ Value" field with a faint "k · M" hint, › caret, a disabled "✓ Apply", then right-aligned "Keys ▾", a history icon with "0 to undo", Undo/Redo. Five Quantity cells are range-selected but the chip still reads "Select editable cells" (column not editable). Lucknow: none (EditToolbar only toggles editing, adds/deletes rows, undo/redo: `packages/datagrid/src/toolbars/EditToolbar.tsx:96-99`).
- [`03-edit-bar-selection.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-edit-bar-selection.png) (§3.3) — Same bar and same 5-cell Quantity selection a moment later; still "Select editable cells", Apply disabled; only tick-driven cell values differ. Lucknow: none.
- [`03-edit-bar-text.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-edit-bar-text.png) (§3.3, §3.2.3) — Focus on a text column (Book); Edit bar unchanged, while the Format bar swaps the $ % # buttons for text quick buttons AB / ab / Ab and a "# Value format ▾" menu. Lucknow: none for the edit bar; Format toolbar has number quick buttons only.
- [`03-edit-history-window.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-edit-history-window.png) (§3.3 item 8, §8.4) — Popped-out Edit history window: header "0 entries · 0 to undo · 0 to redo" with Undo / Redo buttons; table columns TIME ↓, SOURCE, WHAT, CELLS, ROW, BEFORE, AFTER, STATUS; empty-state line explaining that cell, edit-bar, nudge and shortcut edits appear one per line. Lucknow: none.
- [`03-edit-keys-menu.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-edit-keys-menu.png) (§3.3 item 7) — "Keys ▾" dropdown: a PLUS / MINUS list of ~18 "New nudge … +1 / −1" rows (greyed), a SHORTCUTS list of two "New shortcut … H → × 100", and a footer link "Configure in Settings → Plus / Minus / Shortcuts". Lucknow: none.
- [`03-filter-bar.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-filter-bar.png) (§3.1) — Filter bar under the toolbar: funnel icon, four pastel pills each with a dot, label and count badge ("instrumentType: ABS 618", "Bill 347", "Bond 5,500", "productFamily: Corporate 9,886"), a red clear-filters icon, a bookmark (capture) icon, and at the far right a move handle (float) and ×. Status bar shows "Rows: 3,287 of 20,000" (OR within instrumentType, AND with productFamily). Lucknow: none (QuickFilterToolbar has quick search and "Clear column filters").
- [`03-filter-pill-edit.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-filter-pill-edit.png) (§3.1) — Pill editor popover anchored to the ABS pill's ⋮: "Caption" text field with a red trash button beside it, "Filter model (JSON)" resizable code area showing `{"instrumentType":{"values":["ABS"],"filterType":"set"}}`, Cancel and a disabled Save. Lucknow: none.
- [`03-floating-filter.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-floating-filter.png) (§3.1) — Quantity floating filter holds the typed text ">4000" with an ✕ clear and a highlighted filter icon; the bookmark (capture) icon in the filter bar turns green (something to capture); rows drop to 2,056. The Format bar is in Headers mode here, so cell-only controls (font size, borders, $ % #, value format, decimals) are greyed. Lucknow: AG Grid floating filters only, no typed syntax.
- [`03-format-bar-cell.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-bar-cell.png) (§3.2) — Full Format bar in Cells mode on P&L: Cells, selection count "1", B I U, three align buttons (right active), "11 ▾" size, text colour, fill, borders ▾, $ % #, value-format field showing `[Green]#,##0.0,"…` ▾, decimals −/+ (←0 .00 / .00 →0), Templates ▾, Auto, conditional-style icon, fx, "Col…" (Column ▾, truncated) and a › scroll caret plus ⋮. Lucknow: `packages/datagrid/src/toolbars/FormatToolbar.tsx` (same groups; Column opens AG Grid's column menu at :407-412).
- [`03-format-borders.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-borders.png) (§3.2.2) — Borders popover as a single horizontal strip: dashed preview square, side toggles A T R B L, colour select "secondary", style "Solid", width "1 px", a clear-borders icon; colour/style/width are greyed until a side is on. Lucknow: Format toolbar borders menu and column sheet › Cells (`BorderEditor`).
- [`03-format-calc.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-calc.png) (§3.2.7) — "Calculated column" popover: NAME ("PnL / notional (bp)") and "After [P&L ▾]"; EXPRESSION with an operator button palette (+ − × ÷ %, = ≠ < ≤ > ≥, and or not ?:, field, ( ), " "), a code area ("Type [ for columns · Ctrl Space for functions"), key hints (Columns [, Functions Ctrl Space, Commit Ctrl ↵); FORMAT row with $ % # and Value format ▾ plus decimals; footer "Recalculates on every update.", Cancel, disabled "Add column". Lucknow: column menu › Add calculated column… (`DataGrid.tsx:414`) opening the studio calculated panel.
- [`03-format-column-popover.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-column-popover.png) (§3.2.8) — "Column ▾" inspector for P&L: FILTER (Floating filter Off/Standard/Custom = Custom; Filter type Auto/Text/Num/Date/Set/Off = Num; "+ Set filter" toggle), GROUPING (Groupable on, Pivotable off), AGGREGATION (Function "none", Show in header on), BEHAVIOUR (Sortable on, Resizable on, Editable off, Editor "Number", Pinned Left/–/Right, Hidden off). Lucknow: Format toolbar "Column" opens AG Grid's column menu (`FormatToolbar.tsx:407-412`); no per-column filter type/aggregation/sortable controls in the studio.
- [`03-format-conditional.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-conditional.png) (§3.2.6) — "Conditional style" popover: WHEN row [P&L ▾] [less than ▾] [value] ×, "+ Condition", Match All / Any; APPLY TO Columns / Whole row with a "P&L ×" chip and "+ Column ▾"; STYLE presets as "−1,234" samples (Loss, Gain, Loss fill, Gain fill, Warn, Bold), then B I U, size, text colour, fill, borders, and a live sample "−41,920.77"; footer "Saved with the layout.", Cancel, Add rule. Lucknow: Rules panel (expression only) and "Color by sign".
- [`03-format-fill-colour.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-fill-colour.png) (§3.2.1) — Fill menu: a "—" none swatch plus 15 "Aa" tinted swatches in a 6-column grid; CUSTOM row with D and L swatches and "Use"; footer "none" with "× Clear colour" and the note that named colours stay readable in dark and light while a custom colour sets each theme's value. Lucknow: token swatches in Format toolbar; custom is a single CSS colour.
- [`03-format-font-size.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-font-size.png) (§3.2) — Size menu as radio list 9, 10, 11 (checked, tagged "theme"), 12, 13, 14, 16, 18, 20, 24 px. Lucknow: `FONT_SIZES = [9..20]` (`packages/grid-config/src/presets.ts:48`), default shown as a hint (`FormatToolbar.tsx:243`).
- [`03-format-headers.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-headers.png) (§3.2) — Format bar switched to "Headers" (blue): B I U and align stay live; size, borders, $ % #, value format and decimals are greyed; Column button collapses to an icon. Lucknow: Cells/Header switch in FormatToolbar (`target` state, `FormatToolbar.tsx:119`).
- [`03-format-more.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-more.png) (§3.2 item 16) — ⋮ menu at the bar's end: "Cell editor … Number ›" and "Pop out toolbar". Bar is scrolled (‹ caret at left). Lucknow: cell editor in column sheet › Editing; no pop-out.
- [`03-format-panel-window.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-panel-window.png) (§3.2.9) — "Formatting — Positions" window: pills Cells / Headers and Selected / All columns, Undo/Redo, a column picker "P&L ▾"; sections TYPE (Emphasis B/I/U, Alignment, Font size "11px · theme"), PAINT (Text colour none, Fill none, Borders), NUMBER (Format $ % # "Custom 1.2K ▾", Decimals with "1" noted), COLUMN · P&L › FILTER (Floating filter, Filter type …); footer "Clear selected" and red "Clear all styles". Lucknow: none (no pop-out).
- [`03-format-templates.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-templates.png) (§3.2.4) — Templates menu empty state: "No templates yet. Format a column, then save it below.", "Save current as new" with a name field and +, and "Will save: Styles · Formatter". Lucknow: Templates menu with nine fixed templates; no save.
- [`03-format-text-colour.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-text-colour.png) (§3.2.1) — Text colour menu: 17 "Aa" swatches in coloured text (default, secondary, muted, primary, bid, offer, warn and hues) in a 6-column grid; same CUSTOM D/L + Use and footer as fill. Lucknow: Format toolbar text colour tokens.
- [`03-format-value-menu-date.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-value-menu-date.png) (§3.2.3) — Date column (Maturity): quick buttons ISO (active), d-Mon, Time; value-format menu with checkbox items and right-aligned live samples, grouped DATE (ISO 2033-10-06, Day-Mon-Year, Day-Mon-YY, UK, US, Short, Long, Weekday long), DATE & TIME (ISO, ISO minutes, ISO T, Day-Mon-Year time, Day-Mon-YY minutes, US 12-hour, Weekday and time), TIME (hh:mm:ss, hh:mm, 12-hour, 12-hour seconds), footer "More formats… every kind, custom ›". Lucknow: none (no date formats).
- [`03-format-value-menu.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-format-value-menu.png) (§3.2.3) — Number column (P&L): value-format menu with CURRENCY (USD, USD no cents, USD thousands, USD millions, EUR, GBP), PERCENT (Whole, 1 decimal, 2 decimals, Signed, Green / red, Already a percent), TICK (1/32, 1/32+, 1/64, 1/128, 1/256), each with a live sample of the current value; "More formats…" footer. Lucknow: number format menu in FormatToolbar (USD only, 32nds only).
- [`03-header-menu.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/03-header-menu.png) (§4.4) — Column header ⋮ menu for P&L: Sort Ascending/Descending, Pin Column ›, Autosize This Column / All Columns, Group by P&L, Choose Columns, Reset Columns, then the added block Edit column…, Column settings…, Format column…, Style rules…, Calculated columns…. Lucknow: column menu adds Group columns…, Customize column… (⌘I), Edit formula…, Add calculated column…, Rules…, Alerts… (`packages/datagrid/src/DataGrid.tsx:404-416`).
- [`04-customizer-column.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/04-customizer-column.png) (§4, §6.1) — Grid Customizer drawer (right, ~820px): title with live dot, "8 unsaved changes" (amber), pop-out, ?, ×; group tabs Options / Columns / Rules / Editing / Host; sub-tabs Column Settings / Column Groups / Calculated Columns; left rail "COLUMNS 53" with search; right pane name field "P&L" + Reset, inner tabs General / Format / Style / Filter / Group & totals / Cell editor, chip row (TYPE NUMBER, OVERRIDES 2, TEMPLATES 0, PINNED NO, HIDDEN NO, FILTER ON), "01 HEADER" (Column id read-only, Header name, Tooltip), "02 LAYOUT" (Initial width px, Pinned, Initial hide, Sortable / Resizable / Editable as Host default / On / Off); footer Discard, "Save for everyone", Done. Lucknow: studio column sheet (Cells / Header / Editing tabs) and separate panels.
- [`08-edit-bar.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/08-edit-bar.png) (§8.1) — Customizer › Editing › Edit Bar: 01 NUMBERS (Enabled, Increment step 1, k/M/B shorthand on), 02 OPERATIONS (toggle buttons Set + − × ÷, all on), 03 SAFETY (Confirm above 50 cells, Single column only on, Preview before apply off, Record edit history on), 04 TEXT (Enabled, Confirm threshold 50, Single column, Record history), 05 TEXT DROPDOWN (cut off); Reset at top right. Lucknow: none.
- [`08-edit-history.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/08-edit-history.png) (§8.4) — Editing › Edit History: two-column layout, 01 GLOBAL (Enabled, Suspended, Max entries 50, note that Ctrl+Z/Ctrl+Y go through Edit History and AG Grid's own cell undo is off) beside 02 RECORD SOURCES (Smart Edit, Bulk Update, Plus / Minus, Shortcuts, Cell editor toggles); 03 MONITOR embeds the same history table as the window. Lucknow: none (AG Grid undo stack only).
- [`08-plus-minus.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/08-plus-minus.png) (§8.2) — Editing › Plus / Minus: rail with "+ Add nudge" (dashed) and many "New nudge / On · step 1 · all numeric…" rows; detail: 01 GLOBAL (Enabled, Record history, "Use the + and − keys" off with "a stray key never edits a cell"), 02 NUDGE "applies as you type" (Name, Enabled, Columns "Add column…", Increment 1, Decrement blank = same), 03 ONLY WHEN expression editor with operator palette and key hints. Lucknow: none.
- [`08-shortcuts.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/08-shortcuts.png) (§8.3) — Editing › Shortcuts: rail "+ Add shortcut" with three "On · H → × 100 · all numer…" rows; 01 GLOBAL (Enabled, Record history, hint "Focus a numeric cell … and press a configured letter key"); 02 SHORTCUT (Name, Enabled, Key "H", Operation × ÷ + −, Value 100, Columns "Add column…"), plus a note and an "Available columns" field-id list. Lucknow: none.

### Grid options, columns, rules, settings, help (05–07, 09, 10)

All are the Grid Customizer drawer (about 820 px, right side) over a dark grid. Header: "8 unsaved changes", pop-out, help, close. Top tabs: Options · Columns · Rules · Editing · Host. Footer: Discard · Save for everyone · Done.

- [`05-grid-options-01-editing.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-01-editing.png) (§5) — Options › Grid Options. Header: "Search settings…", "Modified 7" and Reset. Left rail lists 19 numbered sections (01 Editing … 19 Colours) with an amber count on changed ones: Appearance 3, Status Bar 2, Grouping 1, Colours 1. Right pane: 01 EDITING with Grid editable (on), Edit trigger (Excel-style dropdown), Disable click editing, Edit Single cell/Full row, Managed row drag, Enter moves down, Enter after edit moves down, Commit on blur, Invalid value Keep editing/Revert, and Pin rows Off/Top & bottom/Top/Bottom. Undo/redo, Undo limit and Edits are requests are greyed out ("set by Edit History"). Lucknow: `datagrid-studio/src/OptionsPanel.tsx` (one AG Grid catalogue grouped by module, with All/Changed/Most used).
- [`05-grid-options-02-appearance.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-02-appearance.png) (§5) — 02 APPEARANCE with a "3 changed" chip, and an amber dot before each changed row. Row numbers; Vertical grid lines, Header dividers and Resize handles each Theme/Show/Hide; Uppercase headers; Toolbar Off/Search; Density dropdown (Ultra 22px, Compact 26px, Comfortable 32px; set to Compact); Row height and Header height "auto" (follow density); Row and column hover highlight; Floating filters with their height and filter input height; Animate rows. Lucknow: catalogue options (`rowHeight`, `headerHeight`, `columnHoverHighlight`, `rowNumbers` as JSON). No density.
- [`05-grid-options-03-selection.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-03-selection.png) (§5) — 03 SELECTION: Row selection dropdown (Off), Checkbox column, Ignore row clicks, Multi-select on click, Group selects children, Select cell text, Cell range selection. Then 04 SORTING: Multi-sort key Shift/Ctrl/Off, Always multi-sort, Sort cycle "Asc → Desc → None", Ignore accents. Lucknow: `rowSelection`/`cellSelection` are edited as JSON in OptionsPanel.
- [`05-grid-options-04-sorting.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-04-sorting.png) (§5) — Scrolled view: 04 SORTING, 05 TOOLTIPS (Cell tooltips, Show Always/When truncated, Show delay 2000, Hide after 10000), and the start of 06 STATUS BAR. Lucknow: `multiSortKey`, `accentedSort`, `tooltipShowDelay` and others in the catalogue.
- [`05-grid-options-05-tooltips.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-05-tooltips.png) (§5) — 05 TOOLTIPS, then 06 STATUS BAR "2 changed": Status bar Shown/Hidden. Four panels, each Off/Left/Centre/Right: Rows (filtered of total), Filtered rows, Total rows, Selected rows. Aggregation with the same choices, then Sum/Average/Min/Max/Count checkboxes. Lucknow: `statusBar` as JSON.
- [`05-grid-options-06-statusBar.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-06-statusBar.png) (§5) — Rest of 06 STATUS BAR, then 07 SIDE BAR: Show side bar, Columns and Filters checkboxes, Opens first "None (closed)", Position Right/Left. Lucknow: `sideBar` as JSON.
- [`05-grid-options-07-sideBar.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-07-sideBar.png) (§5) — 07 SIDE BAR adds "Drag from Columns panel". 08 CHANGE FLASH: Flash on change, Colour by direction ("Up / down tones instead of one colour"), Flash duration 500 and Fade duration 1000 ms. Start of 09. Lucknow: `enableCellChangeFlash` per column through defaultColDef, plus `cellFlashDuration`/`cellFadeDuration`. No direction colours.
- [`05-grid-options-08-changeFlash.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-08-changeFlash.png) (§5) — 08 CHANGE FLASH, then 09 CLIPBOARD & FILL: Copy delimiter Tab (TSV), Disable clipboard API, Block paste, Copy includes headers, Allow cut, Disable context menu, Fill handle, Fill direction Vertical. Then 10 GROUPING "1 changed": Group panel "Always". Lucknow: catalogue options.
- [`05-grid-options-09-clipboardAndFill.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-09-clipboardAndFill.png) (§5) — 09, then 10 GROUPING: Group panel, No sort from panel, Group column "Single column", Expand by default 0, Group total row None/Top/Bottom, Grand total row, Default aggregation, Hide open parents. Lucknow: catalogue.
- [`05-grid-options-10-grouping.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-10-grouping.png) (§5) — 10 GROUPING continued: Hide single-child parents, Show opened group, Hide group counts, Hide agg in header, Hide columns until expanded (greyed out, "not wired yet"), No (Blanks) group, Keep group order on sort, Sticky group rows (applies when the grid reloads). Lucknow: catalogue.
- [`05-grid-options-11-export.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-11-export.png) (§5) — 11 EXPORT: File name "export" ("{date} = the export day"), CSV separator Comma/Semicolon/Tab, Excel sheet "Sheet1", Include column headers, Freeze header row (Excel), Keep formatting in Excel ("Value formats and style-rule colours go into the file"). Then 12 MASTER/DETAIL (one switch) and 13 PIVOT. Lucknow: `exportFileName` prop and `defaultExcelExportParams`/`defaultCsvExportParams` as JSON.
- [`05-grid-options-12-masterDetail.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-12-masterDetail.png) (§5) — 12, then 13 PIVOT: Pivot mode, Pivot panel Never, Row totals Off, Column group totals Off, Expand to depth 0, Grand totals (greyed out, not wired yet), Strict column order, Max generated columns -1. Then 14 FILTERING: Quick filter text box, Search hidden columns, Advanced filter. Lucknow: catalogue.
- [`05-grid-options-13-pivot.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-13-pivot.png) (§5) — 13 and 14 as above, then 15 ADVANCED: Row buffer 10, Update throttle (greyed out, 200, not wired), Async txn wait 50, Conflate async txns (not wired). Lucknow: catalogue.
- [`05-grid-options-14-filtering.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-14-filtering.png) (§5) — 14 FILTERING, 15 ADVANCED (adds Keep scroll on new data, Column virtualisation, Row virtualisation, Debounce vertical scroll, each "applies when the grid reloads"), then 16 DEFAULT COLUMN starts with checkboxes Resizable, Sortable, Filterable. Lucknow: catalogue; creation-only options rebuild the grid after a confirmation.
- [`05-grid-options-15-advanced.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-15-advanced.png) (§5) — 15 ADVANCED, then 16 DEFAULT COLUMN: Resizable, Sortable, Filterable (checked), Editable, Block paste, Skip in keyboard navigation, Lock position, Lock pinning. Lucknow: `defaultColDef` is "managed", with no per-key controls.
- [`05-grid-options-16-defaultColumn.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-16-defaultColumn.png) (§5) — 16 DEFAULT COLUMN, all checkboxes: Lock visibility, No drag to reorder, Rename headers (double-click), Hide header menu, Show un-sort icon, Wrap text, Auto row height, Wrap header text, Auto header height, Groupable…. Lucknow: none per key.
- [`05-grid-options-17-paginationAgGrid.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-17-paginationAgGrid.png) (§5) — 17 PAGINATION · AG GRID: Page the rows, Rows per page 50/100/250/500/Fit, Page-size picker, Hide paging bar. 18 PDF EXPORT · AG GRID: Orientation Landscape/Portrait, Paper A4/Letter, Repeat headers on each page. Start of 19 COLOURS. Lucknow: pagination options and `defaultPdfExportParams` (JSON) in the catalogue.
- [`05-grid-options-18-pdfExportAgGrid.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-18-pdfExportAgGrid.png) (§5) — 18, then 19 COLOURS "1 changed". Each row has a DARK swatch with hex, a LIGHT swatch with hex, and a reset arrow. Rows: Row hover, Row selection, Cell range fill, Cell range border (changed), Cell flash, Tick up, Tick down, Alternate row, Pinned row, Header, Grid lines, Column hover. Lucknow: none; the theme comes from `design-system/src/ag-grid.ts`.
- [`05-grid-options-19-colours.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-19-colours.png) (§5) — The same view as 18 (scrolled to the end of COLOURS). Lucknow: none.
- [`05-grid-options-light.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options-light.png) (§5) — 01 EDITING in the light theme: the same layout, with a white background and blue segmented controls. Lucknow: `colorScheme` per grid.
- [`05-grid-options.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/05-grid-options.png) (§5) — The section's landing view: 01 EDITING with the rail and counts, the same as -01. Lucknow: OptionsPanel.
- [`06-calculated-columns.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-calculated-columns.png) (§6.5) — Columns › Calculated Columns. Rail "COLUMNS 00" with a + button. Right pane: "No calculated columns yet. Name one and write its expression."; a name field (placeholder "PnL / notional (bp)"); a keycap strip (+ − × ÷ % = ≠ < ≤ > ≥ and or not ?: field ( ) " "); a code box "Type [ for columns · Ctrl Space for functions"; and a disabled "+ Add column". Lucknow: `datagrid-studio/src/CalculatedEditor.tsx`, reached from the column menu. No list page and no keycaps.
- [`06-column-groups.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-groups.png) (§6.4) — Columns › Column Groups. Rail "GROUPS 03" lists three "New group" entries, flat. The editor has a name field, ↑/↓ move arrows and Reset. Chips: OPEN BY DEFAULT OFF · MARRY CHILDREN OFF · DEPTH 01 · CHILDREN 0 COL · 0 SUB. Switches for Open by default and Marry children. 01 COLUMNS has an "Add column…" picker, a "+ Subgroup" button and an eye that cycles always → expanded → collapsed. 02 HEADER STYLE: Emphasis B/I/U, Size, Text/fill, Border (A/T/R/B/L sides, colour, style, width). No alignment. Lucknow: `datagrid-studio/src/GroupEditor.tsx`, `datagrid/src/groups.ts` (top-level only, `openByDefault: true` fixed at groups.ts:28).
- [`06-column-settings-1-general.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-settings-1-general.png) (§6.1) — Columns › Column Settings. Rail "COLUMNS 53" with "Filter columns…" search and the column list (P&L selected). A name field with Reset. Tabs: General · Format · Style · Filter · Group & totals · Cell editor. Chips: TYPE NUMBER · OVERRIDES 2 · TEMPLATES 0 · PINNED NO · HIDDEN NO · FILTER ON. 01 HEADER: Column id (read-only), Header name, Tooltip. 02 LAYOUT: Initial width, Pinned, Initial hide, and Sortable/Resizable/Editable each "Host default/On/Off". No Previous/Next arrows in this rail mode. Lucknow: `datagrid-studio/src/ColumnInspector.tsx` and `ColumnTree.tsx`.
- [`06-column-settings-2-format.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-settings-2-format.png) (§6.1) — Format tab. 01 VALUE FORMAT: Format picker "# Custom 1.2K"; Scale ×1/×100/×10 000 ("×10 000 shows a fraction in basis points"); Currency (ISO 4217 text field with Apply). 02 CELL RENDERER: a Renderer dropdown "None (default)". Lucknow: ColumnInspector Cells (Scale K/M/B at ColumnInspector.tsx:510; USD only).
- [`06-column-settings-3-style.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-settings-3-style.png) (§6.1, §6.3) — Style tab. 01 TEMPLATES: "Applied: none" and "Add template…". 02 CELL STYLE note. 03 TYPE: Emphasis B/I/U (no strikethrough); Vertical Top/Middle/Bottom; Alignment left/centre/right (three, no justify); Size "theme". 04 COLOUR: Text and Fill ("Named colours: each has a dark and a light value"). 05 BORDER: sides and line. Lucknow: column sheet › Cells (`StyleFields`, `BorderEditor`); template presets in the sheet header.
- [`06-column-settings-4-filter.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-settings-4-filter.png) (§6.1) — Filter tab: Filter Default; Filter kind "Number (agNumberColumnFilter)"; Floating filter Off/Standard/Custom ("Custom takes >100 · 2025 · a, b · last 6 months"); Buttons apply/clear/reset/cancel toggles; Debounce ms; Close on apply. Lucknow: none.
- [`06-column-settings-5-group-totals.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-settings-5-group-totals.png) (§6.1) — Group & totals tab. 01 ROW GROUPING: Enable row group, Group on load, Enable value, Aggregation dropdown, Enable pivot, Pivot on load, Row group order, Pivot order. Then a "Grid-level" block repeating Group column, Group total row, Grand total row and Hide agg in header. Lucknow: AG Grid's Columns tool panel and column menu.
- [`06-column-settings-6-cell-editor.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-column-settings-6-cell-editor.png) (§6.1) — Cell editor tab: Editor "Number"; Min/max pair; Step ("blank = native"); Precision ("Decimal places stored on commit"). Lucknow: column sheet › Editing (`EditingTab.tsx`): lowest, highest and step, with no precision.
- [`06-expression-editor.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/06-expression-editor.png) (§6.6) — A modal "Expression" dialog over a style rule. Intro: "[field] for a column, or [a.b.c] for a nested path". A keycap strip; a scrollable palette of chips by category (COLUMNS, all 50+ fields; LOGICAL: IF COALESCE IFERROR BLANK NOT AND OR IFS SWITCH CASE ISNULL ISNOTNULL ISEMPTY; MATH: ABS ROUND MIN MAX FLOOR CEIL SQRT POW MOD LOG LOG10 EXP NEAR…); and a code box `[ticker] != null`. Below it, a key hint row: Columns `[`, Functions Ctrl Space, Save Ctrl ↵, Help F1. Clear, Cancel and Save expression buttons. Lucknow: `composites/expression-editor.tsx` (CodeMirror completion) and `expr-field.tsx`. No dialog and no chip palette.
- [`07-alerts-settings.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-alerts-settings.png) (§7) — Rules › Alerts. Rail "ALERT RULES 04", each with a bell, an amber dot and a severity glyph. The editor shows a collapsed "Global settings — apply immediately". 01 RULE Enabled. 02 SEVERITY as four radio cards: Info, Success, Warning (selected), Critical. 03 TRIGGER tabs Expression/Delta/Row. Delta: Column (Position), Mode Percent change/Absolute change/Any change, Threshold 1000, Direction Either/Up only/Down only. 04 MESSAGE template `{rule}: {column} on {rowId} moved {prev} → {value}`. 05 CHANNELS: Toast, Toolbar badge, OpenFin (disabled: "off in the global settings"). 06 DEBOUNCE starts. Lucknow: `datagrid-studio/src/AlertsPanel.tsx`; severity info/warning/critical (`grid-config/src/layout.ts:101`).
- [`07-alerts.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-alerts.png) (§7) — The same alert with Global settings expanded. ALERTS: Enable alerts. HISTORY: Keep last 500. FREQUENCY: Realtime/Throttled/Paused, Default debounce 1000 ms with a slider, Max per second 5 with a slider. CHANNELS: Show toasts, Toolbar badge, OpenFin centre. Lucknow: no global block (fixed 500 log, 30 s default quiet period).
- [`07-all-rules-new.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-all-rules-new.png) (§7) — The All rules page with the "+ New rule" menu open, headed "WHEN SOMETHING IS TRUE OF A ROW…". Items: "Style it: colour, flash, icon", "Notify me: toast, badge", "Leave the row out", "Allow editing". Lucknow: separate Rules and Alerts panels, each with New.
- [`07-all-rules.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-all-rules.png) (§7) — All rules. Filter pills: All 9 · Style 1 · Notify 3 · Remove row 2 · Editing 3; "7 of 9 on". Each row has a switch, a name, a one-line summary "when [ticker] != null → style 1 column" (or "→ notify · warning", "→ leave the row out", "→ allow editing the row"), a coloured kind chip and Edit. Lucknow: none (RulesPanel and AlertsPanel are separate).
- [`07-delete-rules.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-delete-rules.png) (§7) — Delete Row Rules. Rail "DELETE RULES 03" and an Enabled switch. 01 DELETE THE ROW WHEN: keycaps, the expression `[positionId] == ""`, key hints, "✓ Valid". 02 HOW THIS APPLIES: a prose explanation (taken out of the rows, not filtered; comes back when it no longer matches; reads `{{provider.key}}` AppData). Rail footer: "0 rows held out now". Lucknow: none.
- [`07-editing-rules.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-editing-rules.png) (§7) — Editing Rules. Rail entries show "ROW" scope tags. Scope Whole row/Columns, Enabled. The expression `[status] != "Closed"` has a red gutter dot, a squiggle and a red banner "unknown field 'status'". HOW THIS APPLIES explains true = editable, AppData, and that Grid editable off wins. Lucknow: column sheet › Editing "When…" per column (`EditingTab.tsx`).
- [`07-style-rules-editor.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-style-rules-editor.png) (§7) — Style Rules editor. A rail entry "New rule / CELL · P0" with clone and delete (red) icons. Chips: STATUS ACTIVE · SCOPE CELL · PRIORITY 0 · APPLIED 9886 ROWS. Controls: Status switch, Scope Cell dropdown, Priority number, Stop if true. 01 EXPRESSION with keycaps and a pop-out icon. 02 TARGET COLUMNS as chips (Ticker ×) with "Add column…". 03 TYPE: Emphasis B/I/U/S (strikethrough); Alignment with four buttons including justify; Size and Weight "theme". 04 COLOUR Text/Fill. 05 BORDER. Lucknow: `datagrid-studio/src/RulesPanel.tsx` with `StyleFields`.
- [`07-style-rules-flash-indicator.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-style-rules-flash-indicator.png) (§7) — 06 FLASH ON MATCH: Flash switch with Cells/Headers/Both; Mode One shot/Pulse; a row of about 15 colour swatches plus custom; Duration ms (default 700); Style window ("Persistent" = blank). 07 INDICATOR: Icon (None); Target Cells/Headers/Both; Position TL/TR/BL/BR/LM/RM; icon grids grouped Direction, Alert, Status, Lifecycle, Favourite, Classification. 08 VALUE FORMATTER: Format "# None" ("overrides the column's own format (one target column)"). Lucknow: none of these.
- [`07-style-rules-formatter-animate.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-style-rules-formatter-animate.png) (§7) — The end of the same editor: 07 INDICATOR, 08 VALUE FORMATTER, and 09 ANIMATE VALUE (Animate switch, "Spins the value glyph", Style/speed Spin/Reverse/Pulse plus ms). Lucknow: none.
- [`07-style-rules.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/07-style-rules.png) (§7) — Style Rules landing view, the same as the -editor shot (top of the form, no hover icons on the rail entry). Lucknow: RulesPanel.
- [`09-custom-settings.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/09-custom-settings.png) (§9) — Host › Custom Settings. Rail: 01 Toolbar date, 02 Data provider, 03 Event callbacks, 04 Row exclusion, with Reset. TOOLBAR DATE PICKER: Enabled, Provider, Key. DATA PROVIDER: Live "Positions (client-side, 10k updates/s)", Historical, Mode Live/Historical, Refresh view, Reload and an edit icon. EVENT CALLBACKS: "PLATFORM" group (Grid ready, Grid destroyed, Layout loaded, Layout saved, Layout deleted), each a "None" dropdown; "PROVIDER" group below. Lucknow: props (`onGridReady`, `onAlert`, `onToolbarsChange`).
- [`10-help.png`](https://github.com/widgetstools/sframe/blob/main/docs/screenshots/10-help.png) (§10) — The Help panel (the ? icon is active). Left: COOKBOOK with Overview, 1. Excel format strings, 2. Trading formats, 3. Expression syntax, 4. Traffic-light walkthrough, 5. Emoji gallery; footer link "Expression reference". Right: "Formats & expressions cookbook", a WHAT/WHERE/WRITTEN AS table (Value format, Calculated column, Style rule, Alert, Editing rule, Row exclusion), four "Jump to a section" cards, and a "Safety" paragraph. Lucknow: none in the app.

## Design notes from the screenshots

Ideas to borrow if lucknow builds the missing features.

### Toolbar

1. **Toolbar buttons that state what is applied** (`01-overview.png`, `02-grouped-rows.png`): "Sort Family ↑", "Group Book" and "Colour 1 rule" turn into tinted, monospace readouts when active, so the toolbar doubles as a summary of the view. This is cheap to add to lucknow's main toolbar for sort, group and rules.
2. **Empty states that teach** (`02-group-button.png`): the empty Group popover reads "No group yet. Pick a column to group the rows by." above a single picker, with no blank level row.
3. **Columns popover density** (`02-columns-button.png`): switch, then name, then grip on the right, with about 30px rows and a three-button footer (Hide all / Show all / Full chooser…). Show all is disabled when it would do nothing. A good model for a lucknow toolbar popover that reuses `ColumnTree` logic.
4. **Palette rows with a group column** (`02-command-palette*.png`): a muted group label in a fixed left column and the action on the right, with the first result pre-highlighted and a key-hint footer. Lucknow's palette could adopt the fixed group column for scanability.
5. **Save sits beside the picker, not inside it** (`11-toolbar-unsaved.png`, `11-layout-picker-unsaved.png`): the dirty dot appears in both places (the button and the layout row), and the button's label states the audience ("for everyone"). Lucknow could label where a save lands, such as "new personal layout" when the open layout is global.
6. **Density also scales type** (`02-density-*.png`): the three presets change font size as well as row height. A lucknow density control should change the theme's font size and spacing together.
7. **The narrow grid keeps the essentials** (`00-openfin-window.png`): at about 400px wide the toolbar keeps picker, Columns, Sort, Group and a › caret, with gear and ⋮ pinned. Lucknow's main toolbar does not scroll, so this overflow pattern (already in its Format toolbar) is the one to reuse.
8. **Rules readout in the popover** (`02-colour-button.png`): each rule shows its condition as a monospace expression, its scope ("1 column") and an "Aa" preview of its style, with an "N of M on" footer. This would fit a lucknow toolbar entry over `RulesPanel`.

### Bars and editing

1. Kind-aware quick buttons (`03-format-bar-cell`, `03-edit-bar-text`, `03-format-value-menu-date`): the same three-button slot shows $ % #, AB ab Ab, or ISO d-Mon Time depending on the focused column's kind. If lucknow adds date or text formats, it can reuse its existing $ · % · # slot instead of adding more buttons.
2. Value-format menu rows have a checkbox, a label and a live sample of the focused value, right-aligned in monospace, grouped under small caps headings, with one "More formats… every kind, custom ›" footer (`03-format-value-menu*.png`). The samples make a long catalogue easy to scan.
3. Headers mode greys out the cell-only controls instead of hiding them (`03-format-headers`, `03-floating-filter`), so the bar layout does not jump when the mode changes.
4. The borders popover is one horizontal strip (preview, A T R B L, colour, style, width, clear) that stays dense and sits under the bar, and its dependent selects stay disabled until a side is on (`03-format-borders`).
5. Filter pills use a pastel fill and a count badge, and the capture (bookmark) icon turns green only when there is a filter to capture (`03-filter-bar`, `03-floating-filter`). This is a low-cost way to show that the action is now available.
6. The Edit bar is one compact row: selection chip, segmented op group, value with a "k · M" hint, Apply, with Keys and "N to undo" pushed right (`03-edit-bar-editable`). This could sit beside lucknow's current Edit toolbar actions without a second row.
7. Rails of rules show a one-line summary under each name ("On · step 1 · all numeric", "On · H → × 100 · all numer…") (`08-plus-minus`, `08-shortcuts`). Lucknow's `OrderedList` rows could carry the same summary line for rules and alerts. A warning: the screenshots show about 18 identical "New nudge" rows, so new rules should get distinct default names.
8. Settings that could edit cells by accident stay off by default and say why next to the toggle ("Off, they do nothing: a stray key never edits a cell", `08-plus-minus`). Edit History shows its settings and its monitor table on one page (`08-edit-history`), and the same table also opens as a separate window (`03-edit-history-window`). Both patterns suit a lucknow journal.

### Customizer and rules

1. **Per-section changed counts and dirty dots** (`05-grid-options-02-appearance.png`). The rail shows an amber count per section, each section header has an "N changed" chip, and each changed row has a dot in the left gutter. This would fill lucknow's "no per-section counts" gap cheaply, using the existing `set` map in OptionsPanel.tsx:51.
2. **Segmented controls for small enums, dropdowns for 4+** (all 05 shots). Two- or three-way choices (Theme/Show/Hide, Shift/Ctrl/Off, Off/Left/Centre/Right) are inline segments. Longer lists are selects, and numbers are right-aligned inputs with a unit hint ("ms · 0 = until the pointer leaves"). The description line under each label carries units and side effects ("applies when the grid reloads", "not wired yet", "set by Edit History").
3. **Tri-state per-column overrides** (`06-column-settings-1-general.png`). Sortable, Resizable and Editable are "Host default / On / Off", which shows plainly whether the column overrides defaultColDef. This fits lucknow's "Sortable, resizable per column: Missing" row.
4. **Summary chip strip on every editor** (column settings, groups, style rules). Read-only mono chips such as TYPE NUMBER · OVERRIDES 2 · TEMPLATES 0, or STATUS ACTIVE · PRIORITY 0 · APPLIED 9886 ROWS, give the state at a glance before the form. Lucknow's "matches N of M rows" could live in such a strip.
5. **All rules as a one-line sentence list** (`07-all-rules.png`). Each row reads "when <expr> → <effect>" with a kind chip, a switch and Edit. Kind filter pills carry counts, and "7 of 9 on" sits at the right. The New ▾ menu is phrased by outcome ("Style it", "Notify me", "Leave the row out", "Allow editing") rather than by panel name. This is a good model for unifying lucknow's Rules and Alerts panels.
6. **Explain-in-place blocks** (`07-delete-rules.png`, `07-editing-rules.png`). Each rule kind ends with a "HOW THIS APPLIES" prose section, plus a live footer ("0 rows held out now"). Inline errors are a gutter dot, a squiggle and a red banner ("unknown field 'status'").
7. **Expression dialog with a chip palette** (`06-expression-editor.png`). The categorised chips (Columns, Logical, Math, …) above the editor, and the key-hint row (`[` columns, Ctrl Space functions, Ctrl ↵ save, F1 help), make the language discoverable without docs. Lucknow could reuse its completion data to render the same palette in a pop-out from `ExprField`.
8. **Dark/light pairs for every colour** (`05-grid-options-19-colours.png`, and "Named colours: each has a dark and a light value" on Fill). If lucknow adds theme colours or named rule colours, store both values per token so one layout works in both schemes.
