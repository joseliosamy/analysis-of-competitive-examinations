import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MinhasPastasWorkspace } from '@/components/questoes/notebooks/minhas-pastas-workspace';
import { CardBlockSkeleton } from '@/components/ui/skeleton';
import { measureServerOp } from '@/lib/perf/measure';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Minhas Pastas — Questões — Concurso Analytics',
};

async function MinhasPastasContent({ userId }: { userId: string }) {
  const db = await getDb();
  const service = new StudyNotebooksService(db);
  const ctx = { tenantId: userId, userId };

  // Desempenho das pastas NUNCA e calculado no carregamento inicial (sob demanda via clique)
  const [folders, notebooks, trashCount] = await Promise.all([
    service.listFolders(ctx),
    service.listNotebooksWithProgress(ctx),
    service.getTrashCount(ctx),
  ]);

  return (
    <MinhasPastasWorkspace
      initialFolders={folders.map((f) => ({
        ...f,
        deletedAt: f.deletedAt ? f.deletedAt.toISOString() : null,
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
      }))}
      initialNotebooks={notebooks.map((nb) => ({
        ...nb,
        deletedAt: nb.deletedAt ? nb.deletedAt.toISOString() : null,
        createdAt: nb.createdAt.toISOString(),
        updatedAt: nb.updatedAt.toISOString(),
      }))}
      initialTrashCount={trashCount}
    />
  );
}

export default async function QuestoesPage() {
  return measureServerOp('route:/questoes', async () => {
    const { user } = await requireUser('/questoes');

    return (
      <Suspense
        fallback={
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <CardBlockSkeleton />
            <CardBlockSkeleton />
            <CardBlockSkeleton />
          </div>
        }
      >
        <MinhasPastasContent userId={user.id} />
      </Suspense>
    );
  });
}
