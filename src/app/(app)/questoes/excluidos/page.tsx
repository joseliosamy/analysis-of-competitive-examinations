import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LixeiraWorkspace } from '@/components/questoes/notebooks/lixeira-workspace';
import { CardBlockSkeleton } from '@/components/ui/skeleton';
import { measureServerOp } from '@/lib/perf/measure';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Cadernos Excluídos — Questões — Concurso Analytics',
};

async function LixeiraContent({ userId }: { userId: string }) {
  const db = await getDb();
  const service = new StudyNotebooksService(db);
  const trash = await service.listTrashSummary({ tenantId: userId, userId });

  return (
    <LixeiraWorkspace
      initialFolders={trash.folders.map((f) => ({
        ...f,
        deletedAt: f.deletedAt ? f.deletedAt.toISOString() : null,
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
      }))}
      initialNotebooks={trash.notebooks.map((nb) => ({
        ...nb,
        deletedAt: nb.deletedAt ? nb.deletedAt.toISOString() : null,
        createdAt: nb.createdAt.toISOString(),
        updatedAt: nb.updatedAt.toISOString(),
      }))}
    />
  );
}

export default async function ExcluidosPage() {
  return measureServerOp('route:/questoes/excluidos', async () => {
    const { user } = await requireUser('/questoes/excluidos');

    return (
      <Suspense fallback={<CardBlockSkeleton />}>
        <LixeiraContent userId={user.id} />
      </Suspense>
    );
  });
}
