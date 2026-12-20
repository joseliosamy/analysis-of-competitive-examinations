'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Loader2, LogIn } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authClient } from '@/lib/auth-client';

function getSafeCallbackUrl(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) {
    return '/dashboard';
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
        if (result.error.status === 429) {
          setError(
            'Muitas tentativas em curto intervalo. Aguarde alguns segundos e tente novamente.',
          );
          return;
        }
        // Mensagem generica anti-enumeracao de usuarios
        setError('E-mail ou senha invalidos. Verifique suas credenciais e tente novamente.');
        return;
      }

      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError('Nao foi possivel concluir o login agora. Tente novamente.');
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
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          E-mail
        </label>
        <Input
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
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Senha
          </label>
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-[var(--brand-primary)] hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            Esqueci minha senha
          </Link>
        </div>
        <Input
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
        />
      </div>

      <Button type="submit" className="w-full" disabled={isSubmitting}>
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
      </Button>

      <p className="text-center text-sm text-[var(--text-secondary)]">
        Ainda não tem conta?{' '}
        <Link
          href="/register"
          className="font-medium text-[var(--brand-primary)] hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          Criar conta
        </Link>
      </p>
    </form>
  );
}
