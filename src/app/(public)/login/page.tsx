import * as React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthCardShell } from '@/components/auth/auth-card-shell';
import { LoginForm } from '@/components/auth/login-form';
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Entrar',
};

export default async function LoginPage() {
  const authContext = await getServerAuthContext();
  if (authContext) {
    redirect('/dashboard');
  }

  return (
    <AuthCardShell
      mode="login"
      title="Entrar na sua conta"
      subtitle="Análise inteligente do seu desempenho em concursos"
    >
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
