'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Loader2, Lock, Mail } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { authClient } from '@/lib/auth-client';

function getSafeCallbackUrl(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/provas';
  }
  return raw;
}

const MATTE_INPUT_CLASS =
  'h-11 w-full rounded-sm border border-slate-200 bg-slate-50 pl-10 pr-3.5 text-sm text-slate-950 placeholder:text-slate-400 transition-colors focus:border-[var(--brand-primary)] focus:bg-white focus:ring-2 focus:ring-[var(--focus-ring)]/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10 dark:bg-[#1b1d22] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-[var(--brand-primary)] dark:focus:bg-[#202228] dark:focus:ring-[var(--focus-ring)]/25';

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
    <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
      {error ? (
        <Alert variant="error" role="alert" className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </Alert>
      ) : null}

      <div>
        <label htmlFor="login-email" className="sr-only">
          E-mail
        </label>
        <div className="relative">
          <Mail
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500"
            aria-hidden="true"
          />
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            aria-required="true"
            aria-invalid={Boolean(error)}
            placeholder="Digite seu e-mail"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isSubmitting}
            className={MATTE_INPUT_CLASS}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="login-password" className="sr-only">
          Senha
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500"
            aria-hidden="true"
          />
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
            className={MATTE_INPUT_CLASS}
          />
        </div>
        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-[var(--brand-primary)] transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            Esqueci minha senha
          </Link>
        </div>
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-[var(--brand-primary)] px-4 text-sm font-semibold text-white shadow-[0_6px_20px_-4px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-white focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#121316]"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Entrando...
          </>
        ) : (
          'Entrar na plataforma'
        )}
      </button>

      <p className="pt-2 text-center text-xs text-slate-500 dark:text-zinc-500">
        Ainda não tem conta?{' '}
        <Link
          href="/register"
          className="font-semibold text-[var(--brand-primary)] underline-offset-2 hover:underline"
        >
          Criar conta
        </Link>
      </p>
    </form>
  );
}
