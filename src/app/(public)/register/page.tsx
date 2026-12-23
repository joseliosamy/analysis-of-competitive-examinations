import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthCardShell } from '@/components/auth/auth-card-shell';
import { RegisterForm } from '@/components/auth/register-form';
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Criar conta',
};

export default async function RegisterPage() {
  const authContext = await getServerAuthContext();
  if (authContext) {
    redirect('/dashboard');
  }

  return (
    <AuthCardShell
      mode="register"
      title="Criar sua conta"
      subtitle="Seus dados de desempenho ficam isolados e protegidos na sua conta individual"
    >
      <RegisterForm />
    </AuthCardShell>
  );
}
