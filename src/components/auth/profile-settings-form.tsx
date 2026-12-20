'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, Save } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ProfileSettingsFormProps {
  initialName: string;
  email: string;
}

export function ProfileSettingsForm({ initialName, email }: ProfileSettingsFormProps) {
  const router = useRouter();
  const [name, setName] = React.useState(initialName);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatusMessage(null);
    setIsSaving(true);

    try {
      const response = await fetch('/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        error?: { message?: string };
      };

      if (!response.ok || !payload.ok) {
        setError(payload.error?.message ?? 'Não foi possível atualizar o perfil.');
        return;
      }

      setStatusMessage('Nome atualizado com sucesso e registrado na auditoria.');
      router.refresh();
    } catch {
      setError('Falha de comunicação ao salvar alterações.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <Alert variant="error" role="alert">
          {error}
        </Alert>
      ) : null}

      {statusMessage ? (
        <Alert variant="success" className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </Alert>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="profile-email"
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          E-mail da conta
        </label>
        <Input id="profile-email" type="email" value={email} disabled readOnly />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="profile-name"
          className="block text-sm font-medium text-[var(--text-primary)]"
        >
          Nome de exibição
        </label>
        <Input
          id="profile-name"
          name="name"
          type="text"
          required
          aria-required="true"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={isSaving}
        />
      </div>

      <Button type="submit" disabled={isSaving}>
        {isSaving ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Salvando...
          </>
        ) : (
          <>
            <Save className="h-4 w-4" aria-hidden="true" />
            Salvar alterações
          </>
        )}
      </Button>
    </form>
  );
}
