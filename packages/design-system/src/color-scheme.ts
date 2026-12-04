import type { ColorScheme } from './tokens';

export type ColorSchemePreference = ColorScheme | 'system';

const root = () => document.documentElement;

export function getSystemColorScheme(): ColorScheme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Switches the page (or one element) to light or dark: the `dark` class for shadcn/Tailwind and the
 * design system CSS, `data-ag-theme-mode` for AG Grid, and `color-scheme` for native controls.
 */
export function applyColorScheme(scheme: ColorScheme, el: HTMLElement = root()): void {
  el.classList.toggle('dark', scheme === 'dark');
  el.dataset.agThemeMode = scheme;
  el.style.colorScheme = scheme;
}

/** The scheme an element shows: dark when it or an ancestor has the `dark` class. */
export function getColorScheme(el: Element = root()): ColorScheme {
  return el.closest('.dark') ? 'dark' : 'light';
}

const watchers = new Map<HTMLElement, { count: number; stop: () => void }>();

/**
 * Keeps AG Grid's theme mode in step with the `dark` class on an element (default `<html>`), so a
 * shadcn-style theme toggle (next-themes, or your own) also switches every grid. Safe to call more
 * than once; returns a function that stops watching once every caller has stopped.
 */
export function syncAgGridThemeMode(el: HTMLElement = root()): () => void {
  const existing = watchers.get(el);
  if (existing) {
    existing.count++;
  } else {
    const update = () => {
      const scheme = el.classList.contains('dark') ? 'dark' : 'light';
      if (el.dataset.agThemeMode !== scheme) el.dataset.agThemeMode = scheme;
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    watchers.set(el, { count: 1, stop: () => observer.disconnect() });
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const w = watchers.get(el);
    if (w && --w.count === 0) {
      w.stop();
      watchers.delete(el);
    }
  };
}
