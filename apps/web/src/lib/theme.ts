import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'sbc-color-scheme';
const THEME_EVENT = 'sbc-theme-change';

/** Read stored theme preference from localStorage (defaults to OS 'system'). */
export function getThemePreference(): ThemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // ignore storage blocks
  }
  return 'system';
}

/** Resolve the currently rendered light/dark scheme based on preference and OS media query. */
export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

/** Apply theme preference to `<meta name="color-scheme">` and persist in localStorage. */
export function setThemePreference(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const metaValue = pref === 'system' ? 'light dark' : pref;
  if (meta) {
    meta.content = metaValue;
  }

  try {
    if (pref === 'system') {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, pref);
    }
  } catch {
    // ignore storage blocks
  }

  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: pref }));
}

/** React hook keeping theme preference synchronized across components, tabs, and OS shifts. */
export function useTheme() {
  const [preference, setPrefState] = useState<ThemePreference>(() => getThemePreference());
  const [resolvedTheme, setResolved] = useState<ResolvedTheme>(() =>
    resolveTheme(getThemePreference()),
  );

  useEffect(() => {
    const sync = () => {
      const nextPref = getThemePreference();
      setPrefState(nextPref);
      setResolved(resolveTheme(nextPref));
      const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      if (meta) {
        meta.content = nextPref === 'system' ? 'light dark' : nextPref;
      }
    };

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', sync);
    window.addEventListener('storage', sync);
    window.addEventListener(THEME_EVENT, sync);

    return () => {
      media.removeEventListener('change', sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener(THEME_EVENT, sync);
    };
  }, []);

  return {
    preference,
    resolvedTheme,
    setPreference: setThemePreference,
  };
}
