import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Novo Caderno — Questões — Concurso Analytics',
};

export default async function NovoCadernoPage({
  searchParams,
}: {
  searchParams: Promise<{ folderId?: string }>;
}) {
  await requireUser('/questoes/novo-caderno');
  const { folderId } = await searchParams;
  const backHref = folderId ? `/questoes/pastas/${folderId}` : '/questoes';

  return (
    <div className="space-y-6">
      <nav
        aria-label="Navegação estrutural"
        className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
      >
        <Link href="/questoes" className="hover:text-[var(--text-primary)]">
          Questões
        </Link>
        <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
        <Link href="/questoes" className="hover:text-[var(--text-primary)]">
          Minhas pastas
        </Link>
        <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)]">Novo caderno</span>
      </nav>

      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
        <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
          <SlidersHorizontal className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-[var(--text-primary)]">
          Construtor de Cadernos (em breve — Fase C)
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          Os 11 filtros especializados, geração em série e presets salvos já estão prontos no
          backend e serão liberados na interface na próxima etapa.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href={backHref}>
            <Button type="button" variant="outline">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Voltar para {folderId ? 'a pasta' : 'Minhas pastas'}
            </Button>
          </Link>
          <Link href="/questoes/banco">
            <Button type="button" variant="secondary">
              Explorar todas as questões
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
