'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';

export function AuthThemeToggle() {
  const { theme, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
      title={theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 bg-white/75 text-slate-700 shadow-sm backdrop-blur-md transition-colors hover:bg-white/95 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:border-white/15 dark:bg-slate-900/65 dark:text-slate-100 dark:hover:bg-slate-900/85"
    >
      {theme === 'dark' ? (
        <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-blue-600" aria-hidden="true" />
      )}
    </button>
  );
}
