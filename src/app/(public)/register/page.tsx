import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { RegisterForm } from '@/components/auth/register-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
    <Card>
      <CardHeader>
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">Criar conta</h1>
        <CardTitle className="text-sm font-normal text-[var(--text-secondary)]">
          Seus dados de desempenho ficam isolados e protegidos na sua conta individual.
        </CardTitle>
      </CardHeader>
      <CardContent>
        <RegisterForm />
      </CardContent>
    </Card>
  );
}
