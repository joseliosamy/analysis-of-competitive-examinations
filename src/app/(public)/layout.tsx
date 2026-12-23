import type { Metadata } from 'next';
import { AuthThemeToggle } from '@/components/auth/auth-theme-toggle';
import { PrismBackground } from '@/components/auth/prism-background';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: true,
  },
};

export default function PublicAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col text-[var(--text-primary)]">
      <PrismBackground />

      <div className="fixed top-4 right-4 z-20 sm:top-5 sm:right-6">
        <AuthThemeToggle />
      </div>

      <main
        id="main-content"
        className="relative z-10 mx-auto flex w-full max-w-md flex-1 items-center justify-center px-4 py-10 sm:px-6"
      >
        <div className="w-full">{children}</div>
      </main>
    </div>
  );
}
