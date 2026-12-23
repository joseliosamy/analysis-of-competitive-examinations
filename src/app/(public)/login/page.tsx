import * as React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Entrar',
};

function PrismBrandMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="h-6 w-6">
      <path
        d="M12 3L21 19H3L12 3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M12 3V19" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.7" />
      <path d="M7.5 11L16.5 19" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.45" />
    </svg>
  );
}

export default async function LoginPage() {
  const authContext = await getServerAuthContext();
  if (authContext) {
    redirect('/dashboard');
  }

  return (
    <section
      aria-label="Acesso à plataforma"
      className="relative overflow-hidden rounded-2xl border border-white/80 bg-white/75 p-7 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.16)] ring-1 ring-slate-900/5 backdrop-blur-2xl sm:p-8 dark:border-white/15 dark:bg-slate-950/60 dark:shadow-[0_28px_80px_-20px_rgba(0,0,0,0.75)] dark:ring-white/5"
    >
      {/* Brilho especular iridescente na borda superior */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/70 via-45% to-transparent dark:via-cyan-300/65"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/45 to-transparent dark:via-amber-300/35"
      />

      {/* Cabecalho da marca */}
      <div className="mb-7 text-center">
        <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-cyan-500 text-white shadow-[0_8px_28px_-6px_rgba(37,99,235,0.55)]">
          <PrismBrandMark />
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl dark:text-white">
          Concurso Analytics
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
          Análise inteligente do seu desempenho em concursos
        </p>
      </div>

      <React.Suspense
        fallback={
          <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">
            Carregando...
          </p>
        }
      >
        <LoginForm />
      </React.Suspense>
    </section>
  );
}
