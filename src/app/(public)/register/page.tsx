import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthCardShell } from '@/components/auth/auth-card-shell';
import { RegisterForm } from '@/components/auth/register-form';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { DEFAULT_GLOBAL_MAINTENANCE_MESSAGE } from '@/modules/maintenance/types';
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Criar conta',
};

export default async function RegisterPage() {
  const [authContext, maintenance] = await Promise.all([
    getServerAuthContext(),
    getMaintenanceConfig(),
  ]);
  if (authContext) {
    redirect('/dashboard');
  }

  return (
    <AuthCardShell
      mode="register"
      title={maintenance.globalMaintenance ? 'Cadastro suspenso' : 'Criar sua conta'}
      subtitle={
        maintenance.globalMaintenance
          ? 'Sistema temporariamente em manutenção'
          : 'Seus dados de desempenho ficam isolados e protegidos na sua conta individual'
      }
    >
      {maintenance.globalMaintenance ? (
        <div className="space-y-4">
          <div className="rounded-[var(--radius-sm)] border border-amber-500/35 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
            {maintenance.globalMessage || DEFAULT_GLOBAL_MAINTENANCE_MESSAGE}
          </div>
          <p className="text-center text-xs text-[var(--text-secondary)]">
            É administrador?{' '}
            <Link
              href="/login"
              className="font-semibold text-[var(--brand-primary)] hover:underline"
            >
              Acessar login
            </Link>
          </p>
        </div>
      ) : (
        <RegisterForm />
      )}
    </AuthCardShell>
  );
}
