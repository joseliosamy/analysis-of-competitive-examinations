'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Loader2, Lock, Mail } from 'lucide-react';
import { AUTH_INPUT_CLASS, AUTH_SUBMIT_CLASS } from '@/components/auth/auth-card-shell';
import { Alert } from '@/components/ui/alert';
import { authClient } from '@/lib/auth-client';

function getSafeCallbackUrl(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/provas';
  }
  return raw;
}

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
        if (result.error.status === 503) {
          setError(
            result.error.message ||
              'Sistema em manutenção. Apenas administradores podem acessar no momento.',
          );
          return;
        }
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
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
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
            className={AUTH_INPUT_CLASS}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="login-password" className="sr-only">
          Senha
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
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
            className={AUTH_INPUT_CLASS}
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

      <button type="submit" disabled={isSubmitting} className={AUTH_SUBMIT_CLASS}>
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Entrando...
          </>
        ) : (
          'Entrar na plataforma'
        )}
      </button>

      <p className="pt-2 text-center text-xs text-[var(--text-secondary)]">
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
