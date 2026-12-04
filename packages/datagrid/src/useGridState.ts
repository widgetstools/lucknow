import type { AgPublicEventType, GridApi } from 'ag-grid-community';
import { useCallback, useRef, useSyncExternalStore } from 'react';

/** Shallow equality for plain objects and arrays; `Object.is` for everything else. */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Reads a value from the grid for a toolbar, and re-reads it when one of `events` fires.
 *
 * The grid is the source of truth: nothing here pushes into the grid. Reads are batched to at most
 * one per animation frame, however many events fire (live updates can fire hundreds), and the
 * component re-renders only when the value read actually changed (`equals`, shallow by default).
 * So a stream of price updates that leaves the row count alone costs no React render at all.
 */
export function useGridState<T>(
  api: GridApi | null,
  events: readonly AgPublicEventType[],
  read: (api: GridApi) => T,
  initial: T,
  equals: (a: T, b: T) => boolean = shallowEqual,
): T {
  const readRef = useRef(read);
  readRef.current = read;
  const equalsRef = useRef(equals);
  equalsRef.current = equals;
  // Last value handed to React. Replaced only by a value that is not equal to it.
  const snapshot = useRef<{ api: GridApi | null; value: T }>({ api: null, value: initial });
  const eventKey = events.join(',');

  const refresh = useCallback((): boolean => {
    const value = api && !api.isDestroyed() ? readRef.current(api) : initial;
    const prev = snapshot.current;
    if (prev.api === api && equalsRef.current(prev.value, value)) return false;
    snapshot.current = { api, value };
    return true;
    // `initial` is only read when there is no grid, so a new literal each render must not count.
  }, [api]);

  const subscribe = useCallback(
    (notify: () => void) => {
      if (!api || api.isDestroyed()) return () => {};
      let frame = 0;
      const onEvent = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (refresh()) notify();
        });
      };
      const types = eventKey ? (eventKey.split(',') as AgPublicEventType[]) : [];
      types.forEach((t) => api.addEventListener(t, onEvent));
      // The grid may have changed between render and subscription.
      if (refresh()) notify();
      return () => {
        cancelAnimationFrame(frame);
        if (!api.isDestroyed()) types.forEach((t) => api.removeEventListener(t, onEvent));
      };
    },
    [api, eventKey, refresh],
  );

  const getSnapshot = useCallback(() => {
    // First read for a new grid happens during render, so the first paint is already correct.
    if (snapshot.current.api !== api) refresh();
    return snapshot.current.value;
  }, [api, refresh]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Counts data rows (not group rows): all of them, and those passing the current filters.
 * Walks the row model, so call it on events that can change the counts (`rowDataUpdated`,
 * `filterChanged`), not on every model update.
 */
export function countRows(api: GridApi): { total: number; shown: number } {
  let total = 0;
  let shown = 0;
  api.forEachNode((n) => {
    if (!n.group) total++;
  });
  api.forEachNodeAfterFilter((n) => {
    if (!n.group) shown++;
  });
  return { total, shown };
}
