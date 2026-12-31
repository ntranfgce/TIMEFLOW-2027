import { useCallback, useEffect, useState } from 'react';
import type { AppearanceMode } from '../types/navigation';

const APPEARANCE_STORAGE_KEY = 'timeflow_2027_appearance';

function readInitialAppearance(): AppearanceMode {
  try {
    const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
  } catch {
    // Fallback cleanly when storage is unavailable.
  }
  return 'light';
}

function resolveDarkMode(mode: AppearanceMode): boolean {
  if (mode === 'dark') {
    return true;
  }
  if (mode === 'light') {
    return false;
  }
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function useTheme() {
  const [appearance, setAppearanceState] = useState<AppearanceMode>(
    readInitialAppearance,
  );

  const setAppearance = useCallback((mode: AppearanceMode) => {
    setAppearanceState(mode);
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage persistence errors.
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      root.classList.toggle('dark', resolveDarkMode(appearance));
    };

    apply();

    if (appearance !== 'system' || !window.matchMedia) {
      return undefined;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => apply();
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, [appearance]);

  return { appearance, setAppearance };
}
