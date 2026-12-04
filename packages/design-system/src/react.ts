import { useCallback, useEffect, useState } from 'react';

import { applyColorScheme, getSystemColorScheme, type ColorSchemePreference } from './color-scheme';
import type { ColorScheme } from './tokens';

export interface UseColorSchemeOptions {
  /** localStorage key that remembers the choice. Set to `null` to not remember it. */
  storageKey?: string | null;
  /** Used until the user chooses. Default `system`. */
  defaultScheme?: ColorSchemePreference;
}

function stored(key: string | null | undefined): ColorSchemePreference | null {
  if (!key || typeof localStorage === 'undefined') return null;
  const value = localStorage.getItem(key);
  return value === 'light' || value === 'dark' || value === 'system' ? value : null;
}

/**
 * Light / dark / system theme switching for the whole page. Applies the `dark` class, AG Grid's
 * theme mode and `color-scheme` to `<html>`, follows the OS while set to `system`, and remembers
 * the choice. Already using next-themes? Use it instead and call `syncAgGridThemeMode()` once.
 */
export function useColorScheme({ storageKey = 'wt-color-scheme', defaultScheme = 'system' }: UseColorSchemeOptions = {}) {
  const [scheme, setSchemeState] = useState<ColorSchemePreference>(() => stored(storageKey) ?? defaultScheme);
  const [system, setSystem] = useState<ColorScheme>(getSystemColorScheme);
  const resolved: ColorScheme = scheme === 'system' ? system : scheme;

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => applyColorScheme(resolved), [resolved]);

  const setScheme = useCallback(
    (next: ColorSchemePreference) => {
      setSchemeState(next);
      if (storageKey && typeof localStorage !== 'undefined') localStorage.setItem(storageKey, next);
    },
    [storageKey],
  );

  const toggle = useCallback(() => setScheme(resolved === 'dark' ? 'light' : 'dark'), [resolved, setScheme]);

  return { scheme, resolved, setScheme, toggle };
}
