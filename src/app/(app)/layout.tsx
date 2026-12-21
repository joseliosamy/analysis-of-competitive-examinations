import type { Metadata } from 'next';
import { AppNavbar } from '@/components/layout/app-navbar';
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
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppNavbar userName={user.name} userEmail={user.email} />
      <main id="main-content" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {children}
      </main>
    </div>
  );
}
