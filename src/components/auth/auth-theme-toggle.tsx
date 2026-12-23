'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';
import { cn } from '@/lib/utils';

interface AuthThemeToggleProps {
  rounded?: 'sm' | 'full';
}

export function AuthThemeToggle({ rounded = 'sm' }: AuthThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
      title={theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
      className={cn(
        'inline-flex h-10 w-10 items-center justify-center border border-white/60 bg-white/60 text-slate-800 shadow-sm backdrop-blur-xl transition-colors hover:bg-white/85 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:border-white/15 dark:bg-slate-900/65 dark:text-slate-100 dark:hover:bg-slate-900/85',
        rounded === 'full' ? 'rounded-full' : 'rounded-[var(--radius-sm)]',
      )}
    >
      {theme === 'dark' ? (
        <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-blue-600" aria-hidden="true" />
      )}
    </button>
  );
}
