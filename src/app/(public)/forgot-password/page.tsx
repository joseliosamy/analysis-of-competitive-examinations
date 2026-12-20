import type { Metadata } from 'next';
import { ForgotPasswordForm } from '@/components/auth/forgot-password-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Recuperar acesso',
};

export default function ForgotPasswordPage() {
  return (
    <Card>
      <CardHeader>
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">Recuperar acesso</h1>
        <CardTitle className="text-sm font-normal text-[var(--text-secondary)]">
          Informe o e-mail associado à sua conta para iniciar a recuperação de senha.
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ForgotPasswordForm />
      </CardContent>
    </Card>
  );
}
