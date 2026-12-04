import { compare, ExprError, groupKey, isBlank, numberOrNull, wildcard } from './values';

export type AggregateFn = 'SUM' | 'AVERAGE' | 'COUNT' | 'COUNTA' | 'ROWS' | 'MIN' | 'MAX' | 'MEDIAN' | 'STDEV' | 'PERCENTILE' | 'RANK';

/** A fixed condition on a column, from a criteria like ">100", "SELL" or "A*". */
export interface AggregateFilter {
  column: string;
  op: '=' | '<>' | '<' | '<=' | '>' | '>=' | 'like';
  value: unknown;
}

/**
 * One aggregate over the book: a function of a column, over the rows that pass `filters`, split by
 * `buckets` (the columns a row's own criteria compare against, as in SUMIF([Symbol], [@Symbol], …)).
 */
export interface AggregateSpec {
  fn: AggregateFn;
  /** The column aggregated; none for ROWS. */
  column?: string;
  filters?: AggregateFilter[];
  buckets?: string[];
  /** BOOK: every row. VISIBLE: rows that pass the grid's filters. */
  scope: 'BOOK' | 'VISIBLE';
  /** PERCENTILE's k, 0 to 1. */
  k?: number;
}

export const aggregateKey = (s: AggregateSpec) => JSON.stringify([s.fn, s.column ?? null, s.filters ?? [], s.buckets ?? [], s.scope, s.k ?? null]);

/** Reads one aggregate; `bucket` is the row's criteria key, `x` the row's value for RANK. */
export interface AggregateReader {
  key: string;
  get(bucket?: string, x?: number): number;
}

interface Stat {
  rows: number;
  count: number;
  counta: number;
  sum: number;
  sumsq: number;
  min: number;
  max: number;
  extremesStale: boolean;
  /** Values changed since `sorted` was made. */
  dirty: boolean;
  sorted: number[] | null;
  sortedAt: number;
}
const emptyStat = (): Stat => ({ rows: 0, count: 0, counta: 0, sum: 0, sumsq: 0, min: Infinity, max: -Infinity, extremesStale: false, dirty: false, sorted: null, sortedAt: 0 });

interface Contribution {
  bucket: string;
  raw: unknown;
}

function passes(f: AggregateFilter, v: unknown): boolean {
  if (f.op === 'like') return wildcard(String(f.value)).test(String(v ?? ''));
  const c = compare(v, f.value);
  switch (f.op) {
    case '=':
      return c === 0;
    case '<>':
      return c !== 0;
    case '<':
      return c < 0;
    case '<=':
      return c <= 0;
    case '>':
      return c > 0;
    default:
      return c >= 0;
  }
}

class Aggregate<Row> implements AggregateReader {
  readonly key: string;
  private contributions = new Map<string, Contribution>();
  private stats = new Map<string, Stat>();

  constructor(
    readonly spec: AggregateSpec,
    private value: (colId: string, row: Row) => unknown,
    private clock: () => number,
    private maxStaleMs: number,
  ) {
    this.key = aggregateKey(spec);
  }

  private contribution(row: Row): Contribution | null {
    const { spec } = this;
    if (spec.filters?.some((f) => !passes(f, this.value(f.column, row)))) return null;
    const bucket = spec.buckets ? spec.buckets.map((c) => groupKey(this.value(c, row))).join('\u0001') : '';
    return { bucket, raw: spec.column ? this.value(spec.column, row) : null };
  }

  private stat(bucket: string) {
    let s = this.stats.get(bucket);
    if (!s) this.stats.set(bucket, (s = emptyStat()));
    return s;
  }

  private add(c: Contribution) {
    const s = this.stat(c.bucket);
    s.rows++;
    if (!isBlank(c.raw)) s.counta++;
    const x = numberOrNull(c.raw);
    if (x !== null) {
      s.count++;
      s.sum += x;
      s.sumsq += x * x;
      if (x < s.min) s.min = x;
      if (x > s.max) s.max = x;
    }
    s.dirty = true;
  }

  private remove(c: Contribution) {
    const s = this.stats.get(c.bucket);
    if (!s) return;
    if (--s.rows === 0) {
      this.stats.delete(c.bucket);
      return;
    }
    if (!isBlank(c.raw)) s.counta--;
    const x = numberOrNull(c.raw);
    if (x !== null) {
      s.count--;
      s.sum -= x;
      s.sumsq -= x * x;
      if (x <= s.min || x >= s.max) s.extremesStale = true;
    }
    s.dirty = true;
  }

  /** Puts a row in, replacing what it gave before; true when anything changed. */
  set(id: string, row: Row | null): boolean {
    const before = this.contributions.get(id);
    const after = row ? this.contribution(row) : null;
    if (before && after && before.bucket === after.bucket && Object.is(before.raw, after.raw)) return false;
    if (!before && !after) return false;
    if (before) this.remove(before);
    if (after) {
      this.add(after);
      this.contributions.set(id, after);
    } else this.contributions.delete(id);
    return true;
  }

  clear() {
    this.contributions.clear();
    this.stats.clear();
  }

  private numbers(bucket: string): number[] {
    const out: number[] = [];
    for (const c of this.contributions.values()) {
      if (c.bucket !== bucket) continue;
      const x = numberOrNull(c.raw);
      if (x !== null) out.push(x);
    }
    return out;
  }

  private sorted(s: Stat, bucket: string): number[] {
    const now = this.clock();
    if (!s.sorted || (s.dirty && s.sortedAt + this.maxStaleMs <= now)) {
      s.sorted = this.numbers(bucket).sort((a, b) => a - b);
      s.sortedAt = now;
      s.dirty = false;
    }
    return s.sorted;
  }

  get(bucket = '', x?: number): number {
    const s = this.stats.get(bucket) ?? emptyStat();
    if (s.extremesStale) {
      const xs = this.numbers(bucket);
      s.min = Math.min(Infinity, ...xs);
      s.max = Math.max(-Infinity, ...xs);
      s.extremesStale = false;
    }
    switch (this.spec.fn) {
      case 'SUM':
        return s.sum;
      case 'COUNT':
        return s.count;
      case 'COUNTA':
        return s.counta;
      case 'ROWS':
        return s.rows;
      case 'AVERAGE':
        if (!s.count) throw new ExprError('#DIV/0!', 'No numbers to average');
        return s.sum / s.count;
      case 'MIN':
        return s.count ? s.min : 0;
      case 'MAX':
        return s.count ? s.max : 0;
      case 'STDEV':
        if (s.count < 2) throw new ExprError('#DIV/0!', 'STDEV needs two numbers');
        return Math.sqrt(Math.max(0, (s.sumsq - (s.sum * s.sum) / s.count) / (s.count - 1)));
      case 'MEDIAN':
      case 'PERCENTILE': {
        const xs = this.sorted(s, bucket);
        if (!xs.length) throw new ExprError('#NUM!', 'No numbers');
        const pos = (this.spec.fn === 'MEDIAN' ? 0.5 : this.spec.k!) * (xs.length - 1);
        const lo = Math.floor(pos);
        return xs[lo]! + (xs[Math.min(lo + 1, xs.length - 1)]! - xs[lo]!) * (pos - lo);
      }
      case 'RANK': {
        // 1 for the largest, ties share a rank, as in Excel's RANK.
        const xs = this.sorted(s, bucket);
        let lo = 0;
        let hi = xs.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (xs[mid]! <= x!) lo = mid + 1;
          else hi = mid;
        }
        return xs.length - lo + 1;
      }
    }
  }
}

export interface AggregateEngineOptions<Row> {
  /** A row's stable id (the grid's row id). */
  id: (row: Row) => string;
  /** A column's value in a row. */
  value: (colId: string, row: Row) => unknown;
  /** MEDIAN, PERCENTILE and RANK re-sort at most this often while rows change. Default 250 ms. */
  maxStaleMs?: number;
  now?: () => number;
}

/**
 * Whole-book aggregates kept up to date by deltas: a transaction costs the changed rows, not the
 * book. SUM, COUNT, AVERAGE, STDEV and the …IF family update exactly; MIN and MAX rescan only when
 * the current extreme leaves; MEDIAN, PERCENTILE and RANK re-sort at most four times a second.
 */
export class AggregateEngine<Row = unknown> {
  private aggregates = new Map<string, Aggregate<Row>>();
  private book = new Map<string, Row>();
  private visible = new Map<string, Row>();

  constructor(private options: AggregateEngineOptions<Row>) {}

  /** The reader for an aggregate, made (from the current rows) the first time it is asked for. */
  use(spec: AggregateSpec): AggregateReader {
    const key = aggregateKey(spec);
    let agg = this.aggregates.get(key);
    if (!agg) {
      agg = new Aggregate(spec, this.options.value, this.options.now ?? Date.now, this.options.maxStaleMs ?? 250);
      for (const [id, row] of this.rowsOf(spec)) agg.set(id, row);
      this.aggregates.set(key, agg);
    }
    return agg;
  }

  /** Drops aggregates no longer used. */
  retain(keys: Iterable<string>) {
    const keep = new Set(keys);
    for (const key of this.aggregates.keys()) if (!keep.has(key)) this.aggregates.delete(key);
  }

  get size() {
    return this.aggregates.size;
  }

  private rowsOf(spec: AggregateSpec) {
    return spec.scope === 'VISIBLE' ? this.visible : this.book;
  }

  private reload(scope: 'BOOK' | 'VISIBLE', rows: Iterable<Row>): Set<string> {
    const map = scope === 'BOOK' ? this.book : this.visible;
    map.clear();
    for (const row of rows) map.set(this.options.id(row), row);
    const changed = new Set<string>();
    for (const agg of this.aggregates.values()) {
      if (agg.spec.scope !== scope) continue;
      agg.clear();
      for (const [id, row] of map) agg.set(id, row);
      changed.add(agg.key);
    }
    return changed;
  }

  /** Every row of the book; returns the aggregates that changed. */
  load(rows: Iterable<Row>) {
    return this.reload('BOOK', rows);
  }

  /** The rows that pass the grid's filters, for VISIBLE aggregates. */
  loadVisible(rows: Iterable<Row>) {
    return this.reload('VISIBLE', rows);
  }

  /** Applies a transaction by delta; returns the keys of the aggregates that changed. */
  apply(tx: { add?: readonly Row[]; update?: readonly Row[]; remove?: readonly Row[] }): Set<string> {
    const changed = new Set<string>();
    const { id } = this.options;
    const put = (row: Row, present: boolean) => {
      const rowId = id(row);
      if (present) this.book.set(rowId, row);
      else this.book.delete(rowId);
      const shown = this.visible.has(rowId);
      if (shown) {
        if (present) this.visible.set(rowId, row);
        else this.visible.delete(rowId);
      }
      for (const agg of this.aggregates.values()) {
        if (agg.spec.scope === 'VISIBLE' && !shown) continue;
        if (agg.set(rowId, present ? row : null)) changed.add(agg.key);
      }
    };
    for (const row of tx.remove ?? []) put(row, false);
    for (const row of tx.add ?? []) put(row, true);
    for (const row of tx.update ?? []) put(row, true);
    return changed;
  }
}
