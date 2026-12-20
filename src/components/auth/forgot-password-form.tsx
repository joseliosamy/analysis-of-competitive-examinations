'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, Info, Loader2, Mail } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState('');
  const [submitted, setSubmitted] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    setIsSubmitting(true);
    try {
      await fetch('/api/auth/request-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          redirectTo: `${window.location.origin}/login`,
        }),
      });
      // Resposta uniforme para nunca revelar se o e-mail existe na base
      setSubmitted(true);
    } catch {
      setError('Não foi possível processar a solicitação agora. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Alert variant="warning" className="flex items-start gap-2 text-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          O token de recuperação é gerado com expiração segura no servidor, mas o envio real de
          e-mail depende da integração de um provedor SMTP/transacional externo (pendente de
          configuração).
        </span>
      </Alert>

      {submitted ? (
        <Alert variant="success" className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Se o e-mail informado estiver cadastrado, uma solicitação de recuperação foi registrada
            com segurança.
          </span>
        </Alert>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error ? (
            <Alert variant="error" role="alert">
              {error}
            </Alert>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="forgot-email"
              className="block text-sm font-medium text-[var(--text-primary)]"
            >
              E-mail cadastrado
            </label>
            <Input
              id="forgot-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-required="true"
              placeholder="candidato@exemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Solicitando...
              </>
            ) : (
              <>
                <Mail className="h-4 w-4" aria-hidden="true" />
                Solicitar recuperação
              </>
            )}
          </Button>
        </form>
      )}

      <p className="text-center text-sm text-[var(--text-secondary)]">
        <Link
          href="/login"
          className="font-medium text-[var(--brand-primary)] hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          Voltar para o login
        </Link>
      </p>
    </div>
  );
}
