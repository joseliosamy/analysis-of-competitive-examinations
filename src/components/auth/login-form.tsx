'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Loader2, LogIn } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { authClient } from '@/lib/auth-client';

function getSafeCallbackUrl(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/provas';
  }
  return raw;
}

const PRISM_INPUT_CLASS =
  'h-11 w-full rounded-xl border border-slate-300/80 bg-white/80 px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-xs transition-all focus:border-blue-500/80 focus:bg-white focus:ring-2 focus:ring-cyan-500/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/15 dark:bg-slate-900/65 dark:text-slate-50 dark:placeholder:text-slate-400 dark:focus:border-cyan-400/70 dark:focus:bg-slate-900/90 dark:focus:ring-cyan-400/25';

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = getSafeCallbackUrl(searchParams.get('callbackUrl'));

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Informe seu e-mail e sua senha para entrar.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authClient.signIn.email({
        email: email.trim().toLowerCase(),
        password,
      });

      if (result.error) {
        if (result.error.status === 429) {
          setError(
            'Muitas tentativas em curto intervalo. Aguarde alguns segundos e tente novamente.',
          );
          return;
        }
        // Mensagem generica anti-enumeracao de usuarios
        setError('E-mail ou senha inválidos. Verifique suas credenciais e tente novamente.');
        return;
      }

      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError('Não foi possível concluir o login agora. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </Alert>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="login-email"
          className="block text-sm font-medium text-slate-800 dark:text-slate-100"
        >
          E-mail
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-required="true"
          aria-invalid={Boolean(error)}
          placeholder="candidato@exemplo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isSubmitting}
          className={PRISM_INPUT_CLASS}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-slate-800 dark:text-slate-100"
          >
            Senha
          </label>
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-blue-700 hover:underline focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus-visible:outline-none dark:text-sky-300"
          >
            Esqueci minha senha
          </Link>
        </div>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-required="true"
          aria-invalid={Boolean(error)}
          placeholder="Digite sua senha"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isSubmitting}
          className={PRISM_INPUT_CLASS}
        />
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-[0_8px_24px_-6px_rgba(37,99,235,0.55)] transition-all hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-500 dark:shadow-[0_8px_28px_-6px_rgba(56,189,248,0.45)] dark:hover:bg-blue-400"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Entrando...
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Entrar na plataforma
          </>
        )}
      </button>

      <p className="pt-1 text-center text-sm text-slate-600 dark:text-slate-300">
        Ainda não tem conta?{' '}
        <Link
          href="/register"
          className="font-semibold text-blue-700 hover:underline focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus-visible:outline-none dark:text-sky-300"
        >
          Criar conta
        </Link>
      </p>
    </form>
  );
}
