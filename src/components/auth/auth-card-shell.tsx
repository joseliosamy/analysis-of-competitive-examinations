import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

interface AuthCardShellProps {
  mode: 'login' | 'register';
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export const AUTH_INPUT_CLASS =
  'h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--brand-primary)] focus:bg-[var(--bg-surface-solid)] focus:ring-2 focus:ring-[var(--focus-ring)]/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60';

export const AUTH_SUBMIT_CLASS =
  'mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white shadow-[0_6px_20px_-4px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface-solid)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60';

export function AuthCardShell({ mode, title, subtitle, children }: AuthCardShellProps) {
  return (
    <section
      aria-label={mode === 'login' ? 'Acesso à plataforma' : 'Cadastro na plataforma'}
      className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-6 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.18)] sm:p-8 dark:border-white/10 dark:shadow-[0_32px_90px_-24px_rgba(0,0,0,0.85)]"
    >
      {/* Topo: seletor padronizado Entrar / Criar conta */}
      <div className="mb-7 flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Modo de acesso"
          className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1"
        >
          {mode === 'login' ? (
            <span
              role="tab"
              aria-selected="true"
              className="rounded-[6px] bg-[var(--brand-primary)] px-4 py-1.5 text-xs font-semibold text-white shadow-xs"
            >
              Entrar
            </span>
          ) : (
            <Link
              href="/login"
              role="tab"
              aria-selected="false"
              className={cn(
                'rounded-[6px] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]',
              )}
            >
              Entrar
            </Link>
          )}

          {mode === 'register' ? (
            <span
              role="tab"
              aria-selected="true"
              className="rounded-[6px] bg-[var(--brand-primary)] px-4 py-1.5 text-xs font-semibold text-white shadow-xs"
            >
              Criar conta
            </span>
          ) : (
            <Link
              href="/register"
              role="tab"
              aria-selected="false"
              className="rounded-[6px] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              Criar conta
            </Link>
          )}
        </div>

        <Link
          href="/"
          className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          Concurso Analytics
        </Link>
      </div>

      {/* Titulo alinhado a esquerda */}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          {title}
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{subtitle}</p>
      </div>

      {children}
    </section>
  );
}
