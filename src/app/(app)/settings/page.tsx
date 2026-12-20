import type { Metadata } from 'next';
import { Shield } from 'lucide-react';
import { ProfileSettingsForm } from '@/components/auth/profile-settings-form';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthAccountService } from '@/modules/authentication/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Configurações da Conta',
};

export default async function SettingsPage() {
  const { user, session } = await requireUser('/settings');
  const db = await getDb();
  const accountService = new AuthAccountService(db);
  const activeSessions = await accountService.listActiveSessions(user.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">
          Configurações da Conta
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Gerencie seu perfil e revise as sessões ativas vinculadas à sua conta.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Perfil do Usuário</CardTitle>
          </CardHeader>
          <CardContent>
            <ProfileSettingsForm initialName={user.name} email={user.email} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Sessões Ativas</CardTitle>
              <Badge variant="info" className="tabular-nums">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                {activeSessions.length} ativa(s)
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {activeSessions.map((item) => {
                const isCurrent = item.id === session.id;
                return (
                  <li
                    key={item.id}
                    className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">
                        {isCurrent ? 'Sessão atual' : 'Outra sessão'}
                      </span>
                      {isCurrent ? <Badge variant="correct">Atual</Badge> : null}
                    </div>
                    <p className="mt-1 text-[var(--text-secondary)] tabular-nums">
                      Criada em: {item.createdAt.toLocaleString('pt-BR')}
                    </p>
                    <p className="text-[var(--text-secondary)] tabular-nums">
                      Expira em: {item.expiresAt.toLocaleString('pt-BR')}
                    </p>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
