import type { Metadata } from 'next';
import Link from 'next/link';
import { BarChart3 } from 'lucide-react';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: true,
  },
};

export default function PublicAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-white"
              aria-hidden="true"
            >
              <BarChart3 className="h-5 w-5" />
            </div>
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              Análise de Concursos
            </span>
          </Link>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-10 sm:px-6"
      >
        <div className="w-full">{children}</div>
      </main>
    </div>
  );
}
