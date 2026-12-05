import { syncAgGridThemeMode } from '@widgetstools/design-system';
import { agGridTheme } from '@widgetstools/design-system/ag-grid';
import { createGrid, type GetMainMenuItems, type GridApi, type GridOptions, type GridState } from 'ag-grid-community';
import { AllEnterpriseModule, LicenseManager } from 'ag-grid-enterprise';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';

import { DataGridContext, type DataGridContextValue } from './context';
import { ALERT_TOAST_LIMIT, groupOf, parseSeed, type LayoutController, type Seed } from '@widgetstools/grid-config';

import { AlertCenter, AlertWatcher } from './alerts';
import { bindColumns, ColumnSync, ownColumnName } from './columns';
import { EditingDefs } from './editing';
import { EditJournal } from './edits';
import { RowViews } from './views';
import { gridLinks } from './links';
import { ExpressionRuntime } from './expressions';
import { FormatStore } from './format';
import { OptionSync } from './options';
import { DENSITY_HEIGHTS, ThemeSheet } from './theme';
import { ExcelFormats } from './excel';
import { gridActions } from './palette';
import { canGroup, GROUP_ID_PREFIX, groupColumns, selectedColumns } from './groups';
import { withSeed } from './layouts/seedGrid';
import { LayoutSession } from './layouts/session';
import { LayoutStore } from './layouts/store';
import { EditToolbar } from './toolbars/EditToolbar';
import { FormatToolbar } from './toolbars/FormatToolbar';
import { MainToolbar } from './toolbars/MainToolbar';
import { QuickFilterToolbar } from './toolbars/QuickFilterToolbar';
import { cx, Toolbar } from './toolbars/Toolbar';
import { Toasts } from './Toasts';
import { DraftBar } from './DraftBar';
import type { LiveDraft } from './bridge';
import { askAssistant, explainFocusedRow, gridContext, starters, type AssistantSettings } from './assistant';
import { ToolbarSwitcher } from './toolbars/ToolbarSwitcher';
import type { AssistantPanelProps, ColumnInspectorProps, CommandPaletteProps, DataGridProps, StudioRequest, ToolbarId, ToolbarVisibility } from './types';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Defaults the toolbars rely on. Anything in the `gridOptions` prop wins. */
function withDefaults<TData>(options: GridOptions<TData>): GridOptions<TData> {
  return {
    theme: agGridTheme,
    rowSelection: { mode: 'multiRow', checkboxes: false, headerCheckbox: false, enableClickSelection: true },
    // Cell ranges choose the columns the format toolbar formats.
    cellSelection: true,
    // The edit journal undoes cell edits, bulk edits and keys as one history.
    undoRedoCellEditing: false,
    // A value a check refuses keeps its editor open, with the message.
    invalidEditValueMode: 'block',
    sideBar: { toolPanels: ['columns', 'filters'], hiddenByDefault: true },
    ...options,
    defaultColDef: { filter: true, ...options.defaultColDef },
  };
}

const TOOLBAR_IDS: ToolbarId[] = ['main', 'format', 'quickFilter', 'edit', 'custom'];

/** Every toolbar is shown unless set to `false`. */
const normalize = (v: ToolbarVisibility = {}): Record<ToolbarId, boolean> => Object.fromEntries(TOOLBAR_IDS.map((id) => [id, v[id] !== false])) as Record<ToolbarId, boolean>;

const visibilityKey = (v: ToolbarVisibility | undefined) => TOOLBAR_IDS.map((id) => (v?.[id] === false ? 0 : 1)).join('');

/**
 * A React component that hosts a vanilla (framework-free) AG Grid Enterprise grid under a head
 * section of up to five toolbars: main, format, quick filter, edit, and an optional custom toolbar
 * given as children. Hidden toolbars take no space; the grid fills whatever height is left.
 *
 * React only places the grid. It is created once from `gridOptions` and from then on is driven
 * through its `GridApi` (from `onGridReady` or `useDataGrid()`): React state never flows into it,
 * and re-rendering this component never touches it.
 */
function DataGridImpl<TData = any>(props: DataGridProps<TData>) {
  const { title, toolbars, toolbarSwitcher = true, customToolbarLabel = 'Custom toolbar', children, colorScheme, className, style } = props;

  const gridRef = useRef<HTMLDivElement>(null);
  // The only React state: whether the grid exists yet. It changes once, when the grid is created.
  const [api, setApi] = useState<GridApi<TData> | null>(null);
  const [formats] = useState(() => new FormatStore());
  // Saved layouts, when the grid has an id. Created once, like the grid.
  const [seed] = useState<Seed | undefined>(() => (props.seed === undefined ? undefined : parseSeed(props.seed)));
  const [layouts] = useState(() => {
    if (!props.gridId) return null;
    const storage = props.layoutStorage === false ? null : (props.layoutStorage ?? (globalThis.indexedDB ? new LayoutStore() : null));
    return new LayoutSession(props.gridId, formats.layout, storage, seed);
  });

  // Grid Studio: the column inspector, loaded the first time it opens.
  const [expressions] = useState(() => new ExpressionRuntime(() => formats.layout.layout));
  // Alerts and edit warnings: the toasts, the app's onAlert and the studio's log all hear them.
  const [alerts] = useState(() => new AlertCenter(() => formats.layout.layout.alertLimit ?? ALERT_TOAST_LIMIT));
  const [editing] = useState(
    () =>
      new EditingDefs(expressions, (w) =>
        alerts.emit({ alertId: null, name: `${formats.layout.columnName?.(w.colId) ?? w.colId} check`, severity: 'warning', message: w.messages.join(' '), rowId: expressions.rowId(w.row as never) }),
      ),
  );
  // Every cell edit, bulk edit and key, with undo.
  const [journal] = useState(
    () =>
      new EditJournal<TData>(
        expressions,
        editing,
        () => formats.layout.layout,
        (id) => formats.layout.columnName?.(id) ?? id,
      ),
  );
  // Saved filters as pills, and rules that leave rows out or delete them.
  const [views] = useState(() => new RowViews<TData>(expressions, () => formats.layout.layout));
  const [sync] = useState(
    () =>
      new ColumnSync(
        (id) => formats.layout.layout.columns[id],
        formats,
        () => formats.layout.layout.groups,
        expressions,
        editing,
      ),
  );
  const [watcher, setWatcher] = useState<AlertWatcher<TData> | null>(null);
  // The layout's grid options. One the grid only reads at creation makes it again (a new
  // generation), with the rows and state of the one before.
  const [optionSync] = useState(() => new OptionSync<TData>(() => formats.layout.layout, expressions));
  // The layout's density and colors, as a stylesheet scoped to this grid.
  const [theme] = useState(() => new ThemeSheet());
  // Excel export with the layout's formats and rule colors.
  const [excel] = useState(() => new ExcelFormats<TData>(props.gridOptions?.excelStyles, formats, expressions));
  const [generation, setGeneration] = useState(0);
  const carry = useRef<{ state: GridState; rows?: TData[] } | null>(null);
  const [Inspector] = useState(() => {
    const load = props.studio;
    return load ? lazy(() => load().then((m) => ({ default: m.ColumnInspector }))) : null;
  });
  const [Palette] = useState(() => {
    const load = props.studio;
    return load ? lazy(() => load().then((m) => ({ default: m.CommandPalette ?? NoPalette }))) : null;
  });
  const [palette, setPalette] = useState(false);
  const [Assistant] = useState(() => {
    const load = props.studio;
    return load && props.assistant ? lazy(() => load().then((m) => ({ default: m.AssistantPanel ?? NoAssistant }))) : null;
  });
  // The assistant panel: closed (null), or open with words to send at once ('' for none).
  const [asking, setAsking] = useState<string | null>(null);
  // Changes from Copilot or Claude Code over the dev bridge, waiting for Apply or Reject.
  const [draft, setDraft] = useState<LiveDraft | null>(null);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [request, setRequest] = useState<StudioRequest>({});
  const openRef = useRef<(colId?: string, request?: StudioRequest) => void>(() => {});

  // Latest props, read when they are needed rather than pushed anywhere.
  const propsRef = useRef(props);
  propsRef.current = props;

  // Toolbar visibility is the grid's own UI state (the switcher changes it). The `toolbars` prop
  // sets it, and setting the prop to different values later resets it.
  const [visibility, setVisibility] = useState(() => normalize(toolbars));
  const [toolbarsKey, setToolbarsKey] = useState(() => visibilityKey(toolbars));
  if (visibilityKey(toolbars) !== toolbarsKey) {
    setToolbarsKey(visibilityKey(toolbars));
    setVisibility(normalize(toolbars));
  }
  const setToolbar = (id: ToolbarId, visible: boolean) => {
    const next = { ...visibility, [id]: visible };
    setVisibility(next);
    propsRef.current.onToolbarsChange?.(next);
  };

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const p = propsRef.current;
    if (p.licenseKey) LicenseManager.setLicenseKey(p.licenseKey);

    const own = withDefaults<TData>(withSeed(p.gridOptions ?? {}, seed, p.gridId));
    const options: GridOptions<TData> = { ...own, ...optionSync.creationOptions(own), excelStyles: excel.styles };
    if (carry.current) {
      options.initialState = carry.current.state;
      if (carry.current.rows) options.rowData = carry.current.rows;
      carry.current = null;
    }
    // The layout's column settings go in with the column definitions, so the grid starts with them.
    if (options.columnDefs) options.columnDefs = sync.layoutDefs(options.columnDefs);
    options.getMainMenuItems = withStudioItems(options.getMainMenuItems, formats.layout, p.studio ? (id, r) => openRef.current(id, r) : null);
    const created = createGrid<TData>(el, options, {
      modules: p.modules ?? [AllEnterpriseModule],
    });
    // Labels for undo and change lists use the names people see in the header.
    formats.layout.columnName = (id) => {
      const column = created.getColumn(id);
      return column ? (created.getDisplayNameForColumn(column, 'header') ?? undefined) : undefined;
    };
    const unbindColumns = bindColumns(created, formats, sync);
    const detachTheme = theme.attach(el.closest<HTMLElement>('.wt-datagrid') ?? el);
    // Density sets row and header heights as grid options too: an app's own heights would win over
    // the theme's. A height the layout sets as an option wins over density; clearing density puts
    // the app's own back. Rows already measured need telling to measure again.
    const paintTheme = () => {
      const layout = formats.layout.layout;
      if (!theme.update(layout.theme) || created.isDestroyed()) return;
      const density = layout.theme?.density && DENSITY_HEIGHTS[layout.theme.density];
      for (const key of ['rowHeight', 'headerHeight'] as const) {
        if (layout.options?.[key] === undefined) created.setGridOption(key, density ? density[key] : own[key]);
      }
      created.resetRowHeights();
    };
    paintTheme();
    const unhearTheme = formats.subscribe(paintTheme);
    const detachExpressions = expressions.attach(created, el, formats.subscribe);
    const detachExcel = excel.attach(created, el);
    const detachJournal = journal.attach(created, el);
    const detachViews = views.attach(created, formats.subscribe);
    // Other grids on the page can follow the row focused here.
    const unregister = p.gridId ? gridLinks.register(p.gridId, typeof p.title === 'string' ? p.title : p.gridId, created) : undefined;
    const alertWatcher = new AlertWatcher<TData>(expressions, created, alerts);
    const unhearAlerts = alerts.subscribe((n) => n && propsRef.current.onAlert?.(n));
    const onCommitted = (e: { colDef: { colId?: string; field?: string }; column: { getColId(): string }; data: unknown; source?: string }) =>
      e.source === 'edit' && editing.committed(e.column.getColId(), e.data);
    created.addEventListener('cellValueChanged', onCommitted as never);
    const detachLayouts = layouts?.attach(created);
    const detachOptions = optionSync.attach(created, own, formats.subscribe, () => {
      const rows: TData[] = [];
      const clientSide = (created.getGridOption('rowModelType') ?? 'clientSide') === 'clientSide';
      if (clientSide) created.forEachNode((n) => n.data && !n.group && rows.push(n.data));
      carry.current = { state: created.getState(), ...(clientSide && { rows }) };
      setGeneration((g) => g + 1);
    });
    setApi(created);
    setWatcher(alertWatcher);
    p.onGridReady?.(created);
    return () => {
      detachOptions();
      detachLayouts?.();
      unhearAlerts();
      alertWatcher.destroy();
      setWatcher(null);
      if (!created.isDestroyed()) created.removeEventListener('cellValueChanged', onCommitted as never);
      detachExpressions();
      detachExcel();
      detachJournal();
      detachViews();
      unregister?.();
      unhearTheme();
      detachTheme();
      unbindColumns();
      setApi(null);
      created.destroy();
    };
  }, [formats, layouts, seed, sync, expressions, alerts, editing, journal, views, optionSync, theme, generation]);

  // Development only: the app passes `bridge` behind import.meta.env.DEV. It stays connected while
  // the grid is recreated (some options and layout loads do that), so a draft outlives it.
  const apiRef = useRef(api);
  apiRef.current = api;
  useEffect(() => {
    const { bridge, gridId, title } = propsRef.current;
    if (!bridge || !gridId) return;
    let stop: (() => void) | undefined;
    let gone = false;
    bridge()
      .then((m) => {
        if (gone) return;
        stop = m.connectBridge<TData>({
          gridId,
          title: typeof title === 'string' ? title : gridId,
          api: () => apiRef.current,
          layout: formats.layout,
          subscribe: formats.subscribe,
          expressions,
          layoutName: () => layouts?.current?.name,
          onDraft: setDraft,
        });
      })
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, [formats, expressions, layouts]);

  // Opens the inspector on a column: the one asked for, else the focused cell's, else the first.
  // The request opens a group or the column list; without one it shows the column.
  const openInspector = useCallback(
    (colId?: string, next?: StudioRequest) => {
      if (!api || !Inspector) return;
      const id = colId ?? api.getFocusedCell()?.column.getColId() ?? api.getAllDisplayedColumns()[0]?.getColId();
      if (!id) return;
      setAsking(null);
      setInspecting(id);
      setRequest(next ?? {});
    },
    [api, Inspector],
  );
  openRef.current = openInspector;
  const openAssistant = useCallback((prompt?: string) => {
    setInspecting(null);
    setAsking(prompt ?? '');
  }, []);

  // ⌘I / Ctrl+I opens it while focus is in this grid, and ⌘K / Ctrl+K the command palette.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!Inspector) return;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(MAC ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || (key !== 'i' && key !== 'k' && (key !== 'j' || !Assistant))) return;
      if (!rootRef.current?.contains(e.target as Node)) return;
      e.preventDefault();
      if (key === 'k') setPalette(true);
      else if (key === 'j') openAssistant();
      else openRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [Inspector, Assistant, openAssistant]);

  // While the column sheet is open, clicking or moving to another column's cell switches the sheet to it.
  const sheetOpen = inspecting != null;
  useEffect(() => {
    if (!api || !sheetOpen) return;
    const onFocus = () => {
      const id = api.getFocusedCell()?.column.getColId();
      if (id) setInspecting((current) => (current && current !== id ? id : current));
    };
    api.addEventListener('cellFocused', onFocus);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener('cellFocused', onFocus);
    };
  }, [api, sheetOpen]);

  // While it is open, the column list follows the grid: shown, pinned, sized and moved columns.
  const [, setColumnsVersion] = useState(0);
  useEffect(() => {
    if (!api || !sheetOpen) return;
    const events = ['columnVisible', 'columnPinned', 'columnResized', 'columnMoved', 'displayedColumnsChanged'] as const;
    const bump = () => setColumnsVersion((v) => v + 1);
    for (const e of events) api.addEventListener(e, bump);
    return () => {
      if (!api.isDestroyed()) for (const e of events) api.removeEventListener(e, bump);
    };
  }, [api, sheetOpen]);

  // Without an explicit colorScheme, follow the page: a `dark` class on <html> (shadcn's
  // convention) also switches the grid's AG Grid theme mode.
  useEffect(() => (colorScheme ? undefined : syncAgGridThemeMode()), [colorScheme]);

  useEffect(() => () => alerts.destroy(), [alerts]);

  // One context value per grid. `newRow` and `exportFileName` are read from the latest props when
  // a toolbar uses them, so changing them never re-renders the toolbars.
  const context = useMemo<DataGridContextValue<TData>>(
    () => ({
      api,
      formats,
      layouts,
      journal,
      views,
      alerts,
      openInspector: Inspector ? openInspector : null,
      openAssistant: Assistant ? openAssistant : null,
      newRow: () => propsRef.current.newRow?.() ?? {},
      get exportFileName() {
        return propsRef.current.exportFileName ?? 'export';
      },
    }),
    [api, formats, layouts, journal, views, alerts, Inspector, openInspector, Assistant, openAssistant],
  );

  // Read when the palette opens: which exports there are, whether editing is on, unsaved changes.
  const paletteActions = useMemo(
    () => (api && palette ? gridActions(api, layouts, propsRef.current.exportFileName ?? 'export', views, formats.layout.layout) : []),
    [api, layouts, views, formats, palette],
  );

  const hasCustom = children != null && children !== false;
  const show = { ...visibility, custom: visibility.custom && hasCustom };
  const anyToolbar = Object.values(show).some(Boolean);

  return (
    <DataGridContext.Provider value={context as DataGridContextValue}>
      <div ref={rootRef} className={cx('wt-datagrid', colorScheme && `ag-theme-mode ${colorScheme}`, className)} data-ag-theme-mode={colorScheme} style={style}>
        {toolbarSwitcher && <ToolbarSwitcher visibility={visibility} available={hasCustom ? TOOLBAR_IDS : TOOLBAR_IDS.slice(0, 4)} customLabel={customToolbarLabel} onChange={setToolbar} />}
        {anyToolbar && (
          <div className="wt-dg-head">
            {show.main && <MainToolbar title={title} />}
            {show.format && <FormatToolbar />}
            {show.quickFilter && <QuickFilterToolbar />}
            {show.edit && <EditToolbar />}
            {show.custom && (
              <Toolbar label={customToolbarLabel} id="custom">
                {children}
              </Toolbar>
            )}
          </div>
        )}
        {draft && <DraftBar draft={draft} />}
        <div className="wt-dg-main">
          <div className="wt-dg-body">
            <div ref={gridRef} className="wt-dg-grid" />
          </div>
          {api && <Toasts center={alerts} api={api} />}
          {Inspector && api && inspecting && (
            <Suspense fallback={<div className="wt-dg-inspector-loading" aria-busy="true" aria-label="Loading column settings" />}>
              <Inspector
                controller={formats.layout}
                columns={inspectorColumns(api, sync)}
                colId={inspecting}
                request={request}
                expressions={expressions}
                alerts={watcher ? { center: alerts, test: (id) => watcher.test(id) } : undefined}
                gridOptions={{ value: (name) => (api.isDestroyed() ? undefined : api.getGridOption(name as never)) }}
                linkable={() => gridLinks.list().filter((g) => g.id !== propsRef.current.gridId)}
                onColumnChange={setInspecting}
                onColumnState={(colId, patch) => api.applyColumnState({ state: [{ colId, ...patch }] })}
                onClose={() => {
                  setInspecting(null);
                  api.setFocusedCell(api.getFocusedCell()?.rowIndex ?? 0, inspecting);
                }}
              />
            </Suspense>
          )}
          {Palette && api && palette && (
            <Suspense fallback={null}>
              <Palette
                controller={formats.layout}
                columns={inspectorColumns(api, sync)}
                colId={api.getFocusedCell()?.column.getColId()}
                actions={paletteActions}
                onOpen={openInspector}
                panels={{ rules: true, alerts: !!watcher, options: true }}
                onAsk={Assistant ? (prompt) => (setPalette(false), openAssistant(prompt)) : undefined}
                onClose={() => {
                  setPalette(false);
                  const cell = api.getFocusedCell();
                  if (cell) api.setFocusedCell(cell.rowIndex, cell.column, cell.rowPinned);
                }}
              />
            </Suspense>
          )}
          {Assistant && api && asking != null && (
            <Suspense fallback={null}>
              <AssistantMount
                Panel={Assistant}
                api={api}
                controller={formats.layout}
                expressions={expressions}
                title={propsRef.current.title}
                gridId={propsRef.current.gridId}
                layoutName={layouts?.current?.name}
                settings={propsRef.current.assistant!}
                prompt={asking}
                onClose={() => {
                  setAsking(null);
                  // Back to the cell it was opened from: the sheet can't, as the cell may have been drawn again.
                  const cell = api.getFocusedCell();
                  if (cell) api.setFocusedCell(cell.rowIndex, cell.column, cell.rowPinned);
                }}
              />
            </Suspense>
          )}
        </div>
      </div>
    </DataGridContext.Provider>
  );
}

/** Props read only when the grid is created, or only when used: changing them needs no render. */
const READ_ONCE = new Set<keyof DataGridProps>([
  'gridOptions',
  'modules',
  'licenseKey',
  'onGridReady',
  'newRow',
  'exportFileName',
  'onToolbarsChange',
  'gridId',
  'seed',
  'layoutStorage',
  'studio',
  'bridge',
  'assistant',
  'onAlert',
]);

type MenuItems<TData> = ReturnType<GetMainMenuItems<TData>>;

/**
 * Adds column groups and Grid Studio to the column menu, after the app's own items: group the
 * selected columns (or pick them in the column list), customize or ungroup the column's group, and
 * "Customize column…"; on a group header (right-click), customize or ungroup that group. Dragging a
 * column onto another still only moves it.
 */
function withStudioItems<TData>(own: GetMainMenuItems<TData> | undefined, layout: LayoutController, open: ((colId: string, request?: StudioRequest) => void) | null): GetMainMenuItems<TData> {
  return (params) => {
    const items = own ? own(params) : params.defaultItems;
    // A group header the layout made: customize or ungroup it.
    const groupId = params.columnGroup?.getGroupId();
    if (groupId?.startsWith(GROUP_ID_PREFIX)) {
      const group = groupId.slice(GROUP_ID_PREFIX.length);
      const first = params.columnGroup!.getLeafColumns()[0]?.getColId();
      const added: MenuItems<TData> = [{ name: 'Ungroup', action: () => layout.apply({ op: 'group.remove', group }) }];
      if (open && first) added.unshift({ name: 'Customize group…', action: () => open(first, { group }) });
      return [...items, ...(items.length ? ['separator' as const] : []), ...added];
    }
    const colId = params.column?.getColId();
    if (!colId) return items;
    const added: MenuItems<TData> = [];
    const selected = selectedColumns(params.api).map((c) => c.getColId());
    if (selected.includes(colId) && canGroup(layout.layout, selected)) {
      added.push({
        name: `Group ${selected.length} selected columns`,
        action: () => {
          const group = groupColumns(layout, selected);
          open?.(colId, { group });
        },
      });
    } else if (open) {
      added.push({ name: 'Group columns…', action: () => open(colId, { list: true, pick: [colId] }) });
    }
    const group = groupOf(layout.layout, colId);
    const label = group && layout.layout.groups![group]!.label;
    if (group && open) added.push({ name: `Customize group “${label}”…`, action: () => open(colId, { group }) });
    if (group) added.push({ name: `Ungroup “${label}”`, action: () => layout.apply({ op: 'group.remove', group }) });
    if (open) {
      added.push({ name: 'Customize column…', shortcut: MAC ? '⌘I' : 'Ctrl+I', action: () => open(colId) });
      if (layout.layout.calculated?.[colId]) added.push({ name: 'Edit formula…', action: () => open(colId, { section: 'calculated', item: colId }) });
      added.push({ name: 'Add calculated column…', action: () => open(colId, { section: 'calculated', after: colId }) });
      added.push({ name: 'Rules…', action: () => open(colId, { section: 'rules' }) });
      added.push({ name: 'Alerts…', action: () => open(colId, { section: 'alerts' }) });
    }
    return added.length ? [...items, 'separator', ...added] : items;
  };
}

/** Every column in display order, by its own name (before any label from the layout), with its state. */
const NoPalette = (_: CommandPaletteProps) => null;
const NoAssistant = (_: AssistantPanelProps) => null;

/** The assistant panel with what it needs from the grid: requests carry the grid as it is when sent. */
function AssistantMount<TData>(p: {
  Panel: ComponentType<AssistantPanelProps>;
  api: GridApi<TData>;
  controller: LayoutController;
  expressions: ExpressionRuntime<TData>;
  title: ReactNode;
  gridId?: string;
  layoutName?: string;
  settings: AssistantSettings;
  prompt: string;
  onClose: () => void;
}) {
  const { api, expressions, settings } = p;
  const title = typeof p.title === 'string' ? p.title : (p.gridId ?? 'this grid');
  const meta = { gridId: p.gridId ?? 'grid', title, ...(p.layoutName && { layoutName: p.layoutName }) };
  // Read once on opening: the columns held back, and requests to start from.
  const [opening] = useState(() => gridContext(api, expressions, p.controller.layout, { ...settings, sample: 0 }, meta));
  return (
    <p.Panel
      controller={p.controller}
      title={title}
      layoutName={p.layoutName}
      heldBack={opening.heldBack}
      sample={settings.sample ?? 50}
      ask={(request, onEvent, signal) => askAssistant(settings, { ...request, context: gridContext(api, expressions, p.controller.layout, settings, meta) }, onEvent, signal)}
      count={(src) => expressions.count(src)}
      explainRow={() => explainFocusedRow(api, expressions)}
      starters={starters(opening)}
      prompt={p.prompt || undefined}
      onClose={p.onClose}
    />
  );
}

function inspectorColumns(api: GridApi, sync: ColumnSync): ColumnInspectorProps['columns'] {
  return api.getAllGridColumns().map((c) => {
    const id = c.getColId();
    const def = c.getColDef();
    const t = def.cellDataType;
    const numeric = t === 'number' || (Array.isArray(def.type) ? def.type.includes('numericColumn') : def.type === 'numericColumn');
    return {
      id,
      name: ownColumnName(sync, c),
      type: numeric ? 'number' : t === 'text' || t === 'date' || t === 'boolean' ? t : undefined,
      hidden: !c.isVisible(),
      pinned: c.isPinnedLeft() ? 'left' : c.isPinnedRight() ? 'right' : null,
      width: c.getActualWidth(),
    };
  });
}

const sameVisibility = (a: ToolbarVisibility | undefined, b: ToolbarVisibility | undefined) => visibilityKey(a) === visibilityKey(b);

function propsEqual(prev: DataGridProps, next: DataGridProps): boolean {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)] as (keyof DataGridProps)[]);
  for (const key of keys) {
    if (READ_ONCE.has(key)) continue;
    if (key === 'toolbars' ? !sameVisibility(prev.toolbars, next.toolbars) : !Object.is(prev[key], next[key])) {
      return false;
    }
  }
  return true;
}

/**
 * See {@link DataGridImpl}. Memoized: a parent re-render with an inline `gridOptions` object or
 * callback does not re-render the toolbars, since those props are only read when needed.
 */
export const DataGrid = memo(DataGridImpl, propsEqual) as typeof DataGridImpl;
