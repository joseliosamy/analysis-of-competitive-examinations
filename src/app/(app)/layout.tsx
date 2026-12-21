import type { Metadata } from 'next';
import { AppShell } from '@/components/layout/app-shell';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Concurso Analytics',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ProtectedAppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser('/provas');

  return (
    <AppShell userName={user.name} userEmail={user.email}>
      {children}
    </AppShell>
  );
}
