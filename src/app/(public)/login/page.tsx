import * as React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
    <Card>
      <CardHeader>
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">Entrar na plataforma</h1>
        <CardTitle className="text-sm font-normal text-[var(--text-secondary)]">
          Acesse seu painel privado de provas e simulados.
        </CardTitle>
      </CardHeader>
      <CardContent>
        <React.Suspense
          fallback={<p className="text-sm text-[var(--text-secondary)]">Carregando...</p>}
        >
          <LoginForm />
        </React.Suspense>
      </CardContent>
    </Card>
  );
}
