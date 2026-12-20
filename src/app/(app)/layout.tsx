import type { Metadata } from 'next';
import Link from 'next/link';
import {
  BarChart3,
  ClipboardCheck,
  FolderTree,
  History,
  Settings,
  ShieldCheck,
  Target,
  Upload,
} from 'lucide-react';
import { LogoutButton } from '@/components/auth/logout-button';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ProtectedAppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser('/dashboard');

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4">
            <Link
              href="/dashboard"
              className="flex shrink-0 items-center gap-2.5 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-white"
                aria-hidden="true"
              >
                <BarChart3 className="h-5 w-5" />
              </div>
              <span className="text-sm font-semibold whitespace-nowrap text-[var(--text-primary)]">
                Análise de Concursos
              </span>
            </Link>

            <nav aria-label="Navegação principal" className="hidden items-center gap-0.5 lg:flex">
              <Link
                href="/dashboard"
                className="rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                Dashboard
              </Link>
              <Link
                href="/exams"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Provas
              </Link>
              <Link
                href="/history"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                Histórico
              </Link>
              <Link
                href="/simulator"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                Simulador
              </Link>
              <Link
                href="/taxonomy"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
                Taxonomia
              </Link>
              <Link
                href="/imports"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Importar
              </Link>
              <Link
                href="/settings"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[13px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                Conta
              </Link>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-1.5 text-right xl:flex">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-[var(--status-correct-fg)]"
                aria-hidden="true"
              />
              <div className="max-w-[160px]">
                <p className="truncate text-xs leading-tight font-medium text-[var(--text-primary)]">
                  {user.name}
                </p>
                <p className="truncate text-[11px] leading-tight text-[var(--text-secondary)]">
                  {user.email}
                </p>
              </div>
            </div>
            <LogoutButton />
          </div>
        </div>

        <nav
          aria-label="Navegação móvel"
          className="flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-4 py-1.5 sm:px-6 lg:hidden"
        >
          <Link
            href="/dashboard"
            className="rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            Dashboard
          </Link>
          <Link
            href="/exams"
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Provas
          </Link>
          <Link
            href="/history"
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Histórico
          </Link>
          <Link
            href="/simulator"
            className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
            Simulador
          </Link>
          <Link
            href="/taxonomy"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <FolderTree className="h-3.5 w-3.5" aria-hidden="true" />
            Taxonomia
          </Link>
          <Link
            href="/imports"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Importar
          </Link>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            Conta
          </Link>
        </nav>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}
