import * as React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthCardShell } from '@/components/auth/auth-card-shell';
import { LoginForm } from '@/components/auth/login-form';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Entrar',
};

export default async function LoginPage() {
  const [authContext, maintenance] = await Promise.all([
    getServerAuthContext(),
    getMaintenanceConfig(),
  ]);
  if (authContext) {
    redirect('/dashboard');
  }

  return (
    <AuthCardShell
      mode="login"
      title="Entrar na sua conta"
      subtitle="Análise inteligente do seu desempenho em concursos"
    >
      {maintenance.globalMaintenance ? (
        <div
          role="status"
          className="mb-4 rounded-[var(--radius-sm)] border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300"
        >
          <strong>Sistema em manutenção:</strong> acesso liberado temporariamente apenas para
          administradores.
        </div>
      ) : null}

      <React.Suspense
        fallback={
          <p className="py-6 text-center text-sm text-[var(--text-secondary)]">Carregando...</p>
        }
      >
        <LoginForm />
      </React.Suspense>
    </AuthCardShell>
  );
}
