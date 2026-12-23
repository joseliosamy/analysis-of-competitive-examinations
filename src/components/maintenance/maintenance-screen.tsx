'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Loader2, LogOut, ShieldAlert, Wrench } from 'lucide-react';
import { authClient } from '@/lib/auth-client';

interface MaintenanceScreenProps {
  scope: 'GLOBAL' | 'SECTION';
  sectionLabel?: string;
  message: string;
  allowSignOut?: boolean;
}

export function MaintenanceScreen({
  scope,
  sectionLabel,
  message,
  allowSignOut = false,
}: MaintenanceScreenProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);

  async function handleSignOut() {
    setIsLoggingOut(true);
    try {
      await authClient.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center px-4 py-12">
      <div className="w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-7 text-center shadow-sm sm:p-9">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <Wrench className="h-6 w-6" aria-hidden="true" />
        </div>

        <p className="text-xs font-semibold tracking-wider text-amber-600 uppercase dark:text-amber-400">
          {scope === 'GLOBAL' ? 'Manutenção programada' : 'Funcionalidade em manutenção'}
        </p>

        <h1 className="mt-2 text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          {scope === 'GLOBAL'
            ? 'Sistema em Manutenção'
            : `${sectionLabel ?? 'Esta seção'} está em manutenção`}
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">{message}</p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          {scope === 'SECTION' ? (
            <Link
              href="/provas"
              className="inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Voltar para Minhas Provas
            </Link>
          ) : null}

          {allowSignOut ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={isLoggingOut}
              className="inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] disabled:opacity-60"
            >
              {isLoggingOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Sair da conta
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function AdminMaintenanceBanner({
  scope,
  sectionLabel,
}: {
  scope: 'GLOBAL' | 'SECTION';
  sectionLabel?: string;
}) {
  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-amber-500/35 bg-amber-500/12 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300"
    >
      <div className="flex items-center gap-2">
        {scope === 'GLOBAL' ? (
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>
          {scope === 'GLOBAL' ? (
            <>
              <strong>Manutenção Global ativa:</strong> usuários comuns estão bloqueados. Você está
              navegando como Administrador.
            </>
          ) : (
            <>
              <strong>Aba em manutenção:</strong> &ldquo;{sectionLabel}&rdquo; está fechada para
              usuários comuns — acesso liberado como Administrador.
            </>
          )}
        </span>
      </div>
      <Link
        href="/admin"
        className="font-semibold underline underline-offset-2 hover:opacity-80"
      >
        Gerenciar no Painel Admin
      </Link>
    </div>
  );
}
