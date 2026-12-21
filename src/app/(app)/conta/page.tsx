import type { Metadata } from 'next';
import { ProfileSettingsForm } from '@/components/auth/profile-settings-form';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Minha Conta — Concurso Analytics',
};

export default async function ContaPage() {
  const { user } = await requireUser('/conta');

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Minha Conta
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Gerencie suas informações de perfil e acesso.
        </p>
      </div>

      <ProfileSettingsForm initialName={user.name} email={user.email} />
    </div>
  );
}
