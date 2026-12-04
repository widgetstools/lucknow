import type { Layout } from '@widgetstools/grid-config';

/** A layout the user owns: their own, or one imported from someone else's file. */
export interface LayoutRecord {
  id: string;
  /** The grid it belongs to, e.g. `orders-blotter`. */
  grid: string;
  name: string;
  scope: 'personal' | 'shared';
  /** Where an imported layout came from, e.g. "from Ana". */
  origin?: string;
  /** Number of the latest saved version. */
  latest: number;
  updatedAt: number;
}

/** One saved version. Versions never change once written. */
export interface VersionRecord {
  layoutId: string;
  version: number;
  savedAt: number;
  layout: Layout;
}

const DB_VERSION = 1;
const STORES = ['layouts', 'versions', 'drafts', 'meta'] as const;
type StoreName = (typeof STORES)[number];

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/**
 * Layouts saved in this browser, in IndexedDB: `layouts` (one record each), `versions` (immutable,
 * numbered), `drafts` (unsaved changes, so a reload loses nothing) and `meta` (defaults and the
 * last layout each grid showed). Global layouts are not stored: they come from `seed.json`.
 */
export class LayoutStore {
  private db: Promise<IDBDatabase> | null = null;

  constructor(
    readonly name = 'wt-grid-studio',
    private readonly factory: IDBFactory = globalThis.indexedDB,
  ) {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = this.factory.open(this.name, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore('layouts', { keyPath: 'id' }).createIndex('grid', 'grid');
        db.createObjectStore('versions', { keyPath: ['layoutId', 'version'] });
        db.createObjectStore('drafts');
        db.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.db;
  }

  private async read<T>(store: StoreName, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return request(run(db.transaction(store).objectStore(store)));
  }

  private async write(stores: StoreName[], run: (tx: IDBTransaction) => void): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(stores, 'readwrite');
    run(tx);
    await done(tx);
  }

  /** The user's layouts for one grid, by name. */
  async list(grid: string): Promise<LayoutRecord[]> {
    const all = await this.read<LayoutRecord[]>('layouts', (s) => s.index('grid').getAll(grid));
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id: string): Promise<LayoutRecord | undefined> {
    return this.read('layouts', (s) => s.get(id));
  }

  /** Creates a layout with its first version. */
  async create(record: Omit<LayoutRecord, 'id' | 'latest' | 'updatedAt'>, layout: Layout): Promise<LayoutRecord> {
    const now = Date.now();
    const created: LayoutRecord = { ...record, id: newId(), latest: 1, updatedAt: now };
    await this.write(['layouts', 'versions'], (tx) => {
      tx.objectStore('layouts').add(created);
      tx.objectStore('versions').add({ layoutId: created.id, version: 1, savedAt: now, layout } satisfies VersionRecord);
    });
    return created;
  }

  /** Saves the next version of a layout and drops its draft. Returns the updated record. */
  async saveVersion(id: string, layout: Layout): Promise<LayoutRecord> {
    const record = await this.get(id);
    if (!record) throw new Error(`No layout "${id}"`);
    const now = Date.now();
    const next: LayoutRecord = { ...record, latest: record.latest + 1, updatedAt: now };
    await this.write(['layouts', 'versions', 'drafts'], (tx) => {
      tx.objectStore('layouts').put(next);
      tx.objectStore('versions').add({ layoutId: id, version: next.latest, savedAt: now, layout } satisfies VersionRecord);
      tx.objectStore('drafts').delete(id);
    });
    return next;
  }

  /** Every version of a layout, newest first. */
  async versions(id: string): Promise<VersionRecord[]> {
    const range = IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
    const all = await this.read<VersionRecord[]>('versions', (s) => s.getAll(range));
    return all.reverse();
  }

  version(id: string, version: number): Promise<VersionRecord | undefined> {
    return this.read('versions', (s) => s.get([id, version]));
  }

  async rename(id: string, name: string): Promise<void> {
    const record = await this.get(id);
    if (record) await this.write(['layouts'], (tx) => tx.objectStore('layouts').put({ ...record, name }));
  }

  /** Deletes a layout with all its versions and its draft. */
  async remove(id: string): Promise<void> {
    await this.write(['layouts', 'versions', 'drafts'], (tx) => {
      tx.objectStore('layouts').delete(id);
      tx.objectStore('versions').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
      tx.objectStore('drafts').delete(id);
    });
  }

  /** Unsaved changes, keyed by layout id (global layouts included). */
  getDraft(id: string): Promise<Layout | undefined> {
    return this.read('drafts', (s) => s.get(id));
  }

  putDraft(id: string, layout: Layout | undefined): Promise<void> {
    return this.write(['drafts'], (tx) => (layout ? tx.objectStore('drafts').put(layout, id) : tx.objectStore('drafts').delete(id)));
  }

  getMeta<T>(key: string): Promise<T | undefined> {
    return this.read('meta', (s) => s.get(key));
  }

  setMeta(key: string, value: unknown): Promise<void> {
    return this.write(['meta'], (tx) => tx.objectStore('meta').put(value, key));
  }

  close(): void {
    void this.db?.then((db) => db.close());
    this.db = null;
  }
}
