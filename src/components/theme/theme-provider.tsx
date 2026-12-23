'use client';

import * as React from 'react';
import {
  THEME_COOKIE_MAX_AGE,
  THEME_COOKIE_NAME,
  THEME_STORAGE_KEY,
  type ThemeMode,
} from '@/lib/theme';

export type { ThemeMode };

const THEME_EVENT = 'concurso-analytics-theme-change';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

function readCookieTheme(): ThemeMode | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${THEME_COOKIE_NAME}=(dark|light)(?:;|$)`));
  return match?.[1] === 'dark' || match?.[1] === 'light' ? match[1] : null;
}

function persistTheme(mode: ThemeMode) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
  document.cookie = `${THEME_COOKIE_NAME}=${mode}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
}

function applyThemeToDom(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
}

function readClientTheme(fallback: ThemeMode): ThemeMode {
  if (typeof window === 'undefined') return fallback;
  const cookieVal = readCookieTheme();
  if (cookieVal) return cookieVal;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignore storage errors
  }
  const domTheme = document.documentElement.dataset.theme;
  if (domTheme === 'dark' || domTheme === 'light') return domTheme;
  return fallback;
}

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) callback();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

export function ThemeProvider({
  initialTheme = 'light',
  children,
}: {
  initialTheme?: ThemeMode;
  children: React.ReactNode;
}) {
  const getSnapshot = React.useCallback(() => readClientTheme(initialTheme), [initialTheme]);
  const getServerSnapshot = React.useCallback(() => initialTheme, [initialTheme]);

  const theme = React.useSyncExternalStore<ThemeMode>(
    subscribeTheme,
    getSnapshot,
    getServerSnapshot,
  );

  React.useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const setTheme = React.useCallback((next: ThemeMode) => {
    persistTheme(next);
    applyThemeToDom(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggleTheme = React.useCallback(() => {
    const current = readClientTheme(initialTheme);
    const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
    persistTheme(next);
    applyThemeToDom(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, [initialTheme]);

  const value = React.useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return React.useContext(ThemeContext);
}
