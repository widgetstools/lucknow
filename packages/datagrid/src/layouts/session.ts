import type { GridApi, GridState, GridStateKey, StateUpdatedEvent } from 'ag-grid-community';
import {
  LAYOUT_STATE_KEYS,
  diffLayouts,
  emptyLayout,
  freeName,
  makeLayoutFile,
  parseLayout,
  parseLayoutFile,
  pickLayoutState,
  sameJson,
  seedLayout,
  type Layout,
  type LayoutChange,
  type LayoutController,
  type LayoutDifference,
  type LayoutFile,
  type LayoutFileEntry,
  type LayoutGridState,
  type Seed,
  type SeedGrid,
} from '@widgetstools/grid-config';

import type { LayoutRecord, LayoutStore } from './store';

/** A layout as the layout menu lists it. */
export interface LayoutEntry {
  id: string;
  name: string;
  /** `global` layouts come from seed.json and are read-only. */
  scope: 'global' | 'personal' | 'shared';
  /** Latest saved version; for global layouts, the seed version. */
  version: number;
  origin?: string;
  updatedAt?: number;
}

/** One layout of an import, with what importing it would do. */
export interface ImportItem {
  entry: LayoutFileEntry;
  /** The user's layout with the same name, if there is one. */
  existing?: LayoutEntry;
  /** Changes compared with the existing layout, or with an empty layout. */
  differences: LayoutDifference[];
}

export type ImportChoice = 'copy' | 'version' | 'skip';

const GLOBAL = 'global:';
const DRAFT_DELAY_MS = 300;

/** Applies a layout's grid state, resetting the layout keys it leaves out and keeping the rest. */
export function applyGridState(api: GridApi, state: LayoutGridState | undefined): void {
  const keep = new Set<string>(LAYOUT_STATE_KEYS);
  const ignore = Object.keys(api.getState()).filter((k) => !keep.has(k)) as GridStateKey[];
  // Keys the grid leaves out of getState() when empty, which setState would otherwise reset.
  for (const k of ['focusedCell', 'scroll', 'cellSelection', 'rowSelection', 'rowGroupExpansion', 'pagination', 'sideBar'] as GridStateKey[]) {
    if (!ignore.includes(k)) ignore.push(k);
  }
  api.setState({ ...(state as GridState) }, ignore);
}

/**
 * One grid's saved layouts: the global ones from seed.json and the user's own in IndexedDB.
 * Opens, saves, restores, imports and exports them through the grid's layout controller, and
 * keeps unsaved changes (formats and column arrangement) as a draft so a reload loses nothing.
 * Nothing here renders; the layout menu reads it and listens.
 */
export class LayoutSession {
  entries: LayoutEntry[] = [];
  current: LayoutEntry | null = null;
  defaultId: string | null = null;
  ready = false;
  /** True when columns were moved, sized, sorted or filtered since the layout was opened or saved. */
  gridStateDirty = false;

  private api: GridApi | null = null;
  private baseline: LayoutGridState = {};
  private draftTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private versionNumber = 0;
  private readonly seedGrid: SeedGrid | undefined;

  constructor(
    readonly grid: string,
    readonly controller: LayoutController,
    readonly store: LayoutStore | null,
    readonly seed?: Seed,
  ) {
    this.seedGrid = seed?.grids[grid];
  }

  get dirty(): boolean {
    return this.controller.dirty || this.gridStateDirty;
  }

  /** Read-only: global layouts can be copied, not saved over. */
  get canSave(): boolean {
    return !!this.store && !!this.current && this.current.scope !== 'global' && this.dirty;
  }

  /**
   * The draft as it would be saved: formats, plus the parts of the grid's column state that were
   * changed since the layout was opened. Parts left alone keep the layout's own value.
   */
  draftLayout(): Layout {
    const layout = this.controller.layout;
    if (!this.api || !this.gridStateDirty) return layout;
    const now = pickLayoutState(this.api.getState() as Record<string, unknown>);
    const state: Record<string, unknown> = { ...layout.state };
    for (const key of LAYOUT_STATE_KEYS) {
      if (!sameJson(now[key], this.baseline[key])) state[key] = now[key];
    }
    return { ...layout, state: state as LayoutGridState };
  }

  /**
   * Unsaved changes, in plain words. Column changes count against how the grid looked when the
   * layout was opened, so a layout that names only its sort is not "changed" by column widths.
   */
  pendingChanges(): LayoutDifference[] {
    return diffLayouts(this.controller.saved, this.draftLayout(), this.controller);
  }

  /** Connects to the grid and opens the layout it should show. Returns a function that disconnects. */
  attach(api: GridApi): () => void {
    this.api = api;
    this.baseline = pickLayoutState(api.getState() as Record<string, unknown>);
    const onState = (e: StateUpdatedEvent) => this.onGridState(e);
    api.addEventListener('stateUpdated', onState);
    const unsubscribe = this.controller.subscribe((change) => this.onLayoutChange(change));
    void this.init();
    return () => {
      unsubscribe();
      clearTimeout(this.draftTimer);
      if (!api.isDestroyed()) api.removeEventListener('stateUpdated', onState);
      this.api = null;
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.versionNumber;

  /* ───────────── Opening and saving ───────────── */

  async refresh(): Promise<void> {
    const globals: LayoutEntry[] = (this.seedGrid?.layouts ?? []).map((l) => ({
      id: GLOBAL + l.id,
      name: l.name,
      scope: 'global',
      version: this.seed!.seedVersion,
    }));
    const own: LayoutEntry[] = this.store ? (await this.store.list(this.grid)).map(toEntry) : [];
    this.entries = [...globals, ...own];
    if (this.current) this.current = this.entries.find((e) => e.id === this.current!.id) ?? this.current;
    this.emit();
  }

  async open(id: string): Promise<void> {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return;
    await this.flushDraft();
    const saved = await this.savedLayout(entry);
    const draft = await this.store?.getDraft(id);
    try {
      this.controller.load(saved, draft);
    } catch (e) {
      // Unsaved changes that no longer read (saved by a newer version of the app, or damaged):
      // the saved version opens instead. A saved version that doesn't read throws.
      if (draft === undefined) throw e;
      console.warn(`Grid Studio: the unsaved changes to “${entry.name}” could not be read, so the saved version is open.`, e);
      this.controller.load(saved);
    }
    this.current = entry;
    await this.store?.setMeta(`current:${this.grid}`, id);
    this.emit();
  }

  /** Saves the draft as the next version of the current layout. */
  async save(): Promise<void> {
    if (!this.canSave || !this.store || !this.current) return;
    const layout = parseLayout(this.draftLayout());
    const record = await this.store.saveVersion(this.current.id, layout);
    this.markSaved(layout);
    this.current = toEntry(record);
    await this.refresh();
  }

  /** Saves the draft as a new layout of the user's and switches to it. */
  async saveAs(name: string): Promise<void> {
    if (!this.store) return;
    const layout = parseLayout(this.draftLayout());
    const from = this.current;
    const record = await this.store.create({ grid: this.grid, name: freeName(name.trim(), this.entries.map((e) => e.name)), scope: 'personal' }, layout);
    // The changes now live in the new layout; the one they were made on goes back to its saved self.
    clearTimeout(this.draftTimer);
    if (from) await this.store.putDraft(from.id, undefined);
    this.current = toEntry(record);
    this.markSaved(layout);
    await this.store.setMeta(`current:${this.grid}`, record.id);
    await this.refresh();
  }

  /** Drops unsaved changes, column arrangement included. Format changes can be undone. */
  discard(): void {
    const formatsDirty = this.controller.dirty;
    this.controller.discard();
    if (!formatsDirty && this.gridStateDirty && this.api) this.applyState(this.controller.layout.state);
    this.gridStateDirty = false;
    clearTimeout(this.draftTimer);
    if (this.current) void this.store?.putDraft(this.current.id, undefined);
    this.emit();
  }

  /** Makes a saved version the draft. Saved versions never change, so nothing is lost. */
  async restore(version: number): Promise<void> {
    if (!this.store || !this.current) return;
    const record = await this.store.version(this.current.id, version);
    if (record) this.controller.replace(record.layout, `Restore v${version}`);
  }

  async setDefault(id: string | null): Promise<void> {
    this.defaultId = id;
    await this.store?.setMeta(`default:${this.grid}`, id);
    this.emit();
  }

  async remove(id: string): Promise<void> {
    if (!this.store || id.startsWith(GLOBAL)) return;
    await this.store.remove(id);
    if (this.defaultId === id) await this.setDefault(null);
    const wasCurrent = this.current?.id === id;
    if (wasCurrent) this.current = null;
    await this.refresh();
    if (wasCurrent) await this.openStartLayout();
  }

  versions(): Promise<{ version: number; savedAt: number; layout: Layout }[]> {
    return this.store && this.current && this.current.scope !== 'global' ? this.store.versions(this.current.id) : Promise.resolve([]);
  }

  /* ───────────── Import and export ───────────── */

  async exportFile(ids: string[], withHistory: boolean): Promise<LayoutFile> {
    const layouts: LayoutFileEntry[] = [];
    for (const id of ids) {
      const entry = this.entries.find((e) => e.id === id);
      if (!entry) continue;
      const item: LayoutFileEntry = { name: entry.name, layout: await this.savedLayout(entry) };
      if (entry.origin) item.origin = entry.origin;
      if (withHistory && this.store && entry.scope !== 'global') {
        const versions = await this.store.versions(id);
        item.history = versions
          .slice(1)
          .reverse()
          .map((v) => ({ version: v.version, savedAt: new Date(v.savedAt).toISOString(), layout: v.layout }));
      }
      layouts.push(item);
    }
    return makeLayoutFile(this.grid, layouts);
  }

  /** Reads a layout file and says what importing it would do, without writing anything. */
  previewImport(text: string): { file: LayoutFile; items: ImportItem[] } {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('This file is not JSON. Choose a .gridlayout.json file exported from a grid.');
    }
    const file = parseLayoutFile(json);
    if (file.grid !== this.grid) throw new Error(`These layouts are for the "${file.grid}" grid, not "${this.grid}".`);
    const own = this.entries.filter((e) => e.scope !== 'global');
    const items = file.layouts.map((entry) => {
      const existing = own.find((e) => e.name === entry.name);
      return { entry, existing, differences: [] as LayoutDifference[] };
    });
    return { file, items };
  }

  /** Fills in each item's change list (needs the existing layouts, so it reads storage). */
  async describeImport(items: ImportItem[]): Promise<ImportItem[]> {
    return Promise.all(
      items.map(async (item) => ({
        ...item,
        differences: diffLayouts(item.existing ? await this.savedLayout(item.existing) : emptyLayout(), item.entry.layout, this.controller),
      })),
    );
  }

  /** Writes the chosen layouts. Returns how many were imported. */
  async applyImport(items: ImportItem[], choices: ImportChoice[]): Promise<number> {
    if (!this.store) return 0;
    let count = 0;
    const names = this.entries.map((e) => e.name);
    for (const [i, item] of items.entries()) {
      const choice = choices[i] ?? 'copy';
      if (choice === 'skip') continue;
      if (choice === 'version' && item.existing) {
        await this.store.saveVersion(item.existing.id, item.entry.layout);
      } else {
        const name = freeName(item.entry.name, names);
        names.push(name);
        await this.store.create({ grid: this.grid, name, scope: 'shared', origin: item.entry.origin ?? 'imported' }, item.entry.layout);
      }
      count++;
    }
    await this.refresh();
    return count;
  }

  /* ───────────── Internals ───────────── */

  private async init(): Promise<void> {
    if (this.store) {
      this.defaultId = (await this.store.getMeta<string>(`default:${this.grid}`)) ?? null;
      // A newer seed replaces the global layouts: unsaved edits of the old ones no longer apply.
      const seedKey = `seed:${this.grid}`;
      const applied = await this.store.getMeta<number>(seedKey);
      if (this.seed && applied !== this.seed.seedVersion) {
        for (const l of this.seedGrid?.layouts ?? []) await this.store.putDraft(GLOBAL + l.id, undefined);
        await this.store.setMeta(seedKey, this.seed.seedVersion);
      }
    }
    await this.refresh();
    await this.openStartLayout();
    this.ready = true;
    this.emit();
  }

  /** The last layout shown, else the user's default, else the seed's, else the first. */
  private async openStartLayout(): Promise<void> {
    const last = await this.store?.getMeta<string>(`current:${this.grid}`);
    const seedDefault = this.seedGrid?.defaultLayout ? GLOBAL + this.seedGrid.defaultLayout : undefined;
    const ids = [last, this.defaultId, seedDefault, ...this.entries.map((e) => e.id)].filter((c, i, all): c is string => !!c && all.indexOf(c) === i && this.entries.some((e) => e.id === c));
    // A layout that can't be read (saved by a newer version of the app) is skipped, so the grid still opens.
    for (const id of ids) {
      try {
        return await this.open(id);
      } catch (e) {
        console.warn(`Grid Studio: layout ${id} could not be opened.`, e);
      }
    }
  }

  private async savedLayout(entry: LayoutEntry): Promise<Layout> {
    if (entry.scope === 'global') {
      const layout = this.seedGrid?.layouts?.find((l) => GLOBAL + l.id === entry.id);
      return layout ? seedLayout(layout) : emptyLayout();
    }
    return (await this.store?.version(entry.id, entry.version))?.layout ?? emptyLayout();
  }

  private markSaved(layout: Layout): void {
    this.controller.markSaved(layout);
    this.baseline = layout.state ?? {};
    this.gridStateDirty = false;
  }

  private onLayoutChange(change: LayoutChange): void {
    // Opening, restoring, undoing a restore or discarding can change the column arrangement.
    const stateChanged = change.reason === 'load' || (change.reason !== 'save' && change.layout.state !== change.previous.state);
    if (stateChanged && this.api && !this.api.isDestroyed()) {
      this.applyState(change.layout.state);
      this.gridStateDirty = false;
    }
    this.scheduleDraft();
    this.emit();
  }

  private applyState(state: LayoutGridState | undefined): void {
    if (!this.api) return;
    applyGridState(this.api, state);
    this.baseline = pickLayoutState(this.api.getState() as Record<string, unknown>);
  }

  private onGridState(e: StateUpdatedEvent): void {
    const layoutKey = e.sources.some((s) => (LAYOUT_STATE_KEYS as readonly string[]).includes(s));
    if (!layoutKey && !e.sources.includes('api')) return;
    const now = pickLayoutState(e.state as Record<string, unknown>);
    if (e.sources.includes('api') || e.sources.includes('gridInitializing')) {
      // The grid starting up, or finishing a layout applied with setState(): the new baseline.
      // The grid batches events, so a user change may arrive in the same one: keep the keys it
      // names apart, so that change still counts.
      const baseline: LayoutGridState = { ...this.baseline };
      for (const key of LAYOUT_STATE_KEYS) {
        if (e.sources.includes(key)) continue;
        if (now[key] === undefined) delete baseline[key];
        else baseline[key] = now[key];
      }
      this.baseline = baseline;
      if (!layoutKey) return;
    }
    const dirty = !sameJson(now, this.baseline);
    if (dirty === this.gridStateDirty) {
      if (dirty) this.scheduleDraft();
      return;
    }
    this.gridStateDirty = dirty;
    this.scheduleDraft();
    this.emit();
  }

  private scheduleDraft(): void {
    if (!this.store || !this.current) return;
    clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => void this.flushDraft(), DRAFT_DELAY_MS);
  }

  private async flushDraft(): Promise<void> {
    clearTimeout(this.draftTimer);
    this.draftTimer = undefined;
    if (!this.store || !this.current) return;
    await this.store.putDraft(this.current.id, this.dirty ? this.draftLayout() : undefined);
  }

  private emit(): void {
    this.versionNumber++;
    for (const l of [...this.listeners]) l();
  }
}

const toEntry = (r: LayoutRecord): LayoutEntry => ({
  id: r.id,
  name: r.name,
  scope: r.scope,
  version: r.latest,
  origin: r.origin,
  updatedAt: r.updatedAt,
});
