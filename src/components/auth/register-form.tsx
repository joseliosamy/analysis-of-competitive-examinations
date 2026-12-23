'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Loader2, Lock, Mail, User } from 'lucide-react';
import { AUTH_INPUT_CLASS, AUTH_SUBMIT_CLASS } from '@/components/auth/auth-card-shell';
import { Alert } from '@/components/ui/alert';
import { authClient } from '@/lib/auth-client';

export function RegisterForm() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Informe seu nome com pelo menos 2 caracteres.');
      return;
    }

    if (!email.trim() || !email.includes('@')) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    if (password.length < 8) {
      setError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      setError('A confirmação de senha não confere com a senha informada.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authClient.signUp.email({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      });

      if (result.error) {
        setError('Não foi possível criar a conta. Verifique os dados informados ou tente entrar.');
        return;
      }

      router.push('/provas');
      router.refresh();
    } catch {
      setError('Erro ao criar conta. Tente novamente em instantes.');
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
        <label htmlFor="register-name" className="sr-only">
          Nome
        </label>
        <div className="relative">
          <User
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            aria-required="true"
            placeholder="Seu nome completo"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={isSubmitting}
            className={AUTH_INPUT_CLASS}
          />
        </div>
      </div>

      <div>
        <label htmlFor="register-email" className="sr-only">
          E-mail
        </label>
        <div className="relative">
          <Mail
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            aria-required="true"
            placeholder="Digite seu e-mail"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isSubmitting}
            className={AUTH_INPUT_CLASS}
          />
        </div>
      </div>

      <div>
        <label htmlFor="register-password" className="sr-only">
          Senha
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            aria-required="true"
            placeholder="Crie uma senha (mín. 8 caracteres)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isSubmitting}
            className={AUTH_INPUT_CLASS}
          />
        </div>
      </div>

      <div>
        <label htmlFor="register-confirm-password" className="sr-only">
          Confirmar senha
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            id="register-confirm-password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            aria-required="true"
            placeholder="Repita sua senha"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={isSubmitting}
            className={AUTH_INPUT_CLASS}
          />
        </div>
      </div>

      <button type="submit" disabled={isSubmitting} className={AUTH_SUBMIT_CLASS}>
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Criando conta...
          </>
        ) : (
          'Criar conta gratuita'
        )}
      </button>

      <p className="pt-2 text-center text-xs text-[var(--text-secondary)]">
        Já possui uma conta?{' '}
        <Link
          href="/login"
          className="font-semibold text-[var(--brand-primary)] underline-offset-2 hover:underline"
        >
          Entrar
        </Link>
      </p>
    </form>
  );
}
