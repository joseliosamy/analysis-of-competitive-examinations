import * as React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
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
    <section
      aria-label="Acesso à plataforma"
      className="rounded-[24px] border border-slate-200/90 bg-white p-6 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.18)] sm:p-8 dark:border-white/10 dark:bg-[#121316] dark:shadow-[0_32px_90px_-24px_rgba(0,0,0,0.85)]"
    >
      {/* Topo: seletor em pilula Entrar / Criar conta */}
      <div className="mb-7 flex items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Modo de acesso"
          className="inline-flex items-center rounded-full border border-slate-200/80 bg-slate-100 p-1 dark:border-white/8 dark:bg-[#0a0b0e]"
        >
          <span
            role="tab"
            aria-selected="true"
            className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-xs dark:bg-[#23252b] dark:text-white"
          >
            Entrar
          </span>
          <Link
            href="/register"
            role="tab"
            aria-selected="false"
            className="rounded-full px-4 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            Criar conta
          </Link>
        </div>

        <span className="text-xs font-medium text-slate-400 dark:text-zinc-500">
          Concurso Analytics
        </span>
      </div>

      {/* Titulo alinhado a esquerda */}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Entrar na sua conta
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
          Análise inteligente do seu desempenho em concursos
        </p>
      </div>

      <React.Suspense
        fallback={
          <p className="py-6 text-center text-sm text-slate-500 dark:text-zinc-400">
            Carregando...
          </p>
        }
      >
        <LoginForm />
      </React.Suspense>
    </section>
  );
}
