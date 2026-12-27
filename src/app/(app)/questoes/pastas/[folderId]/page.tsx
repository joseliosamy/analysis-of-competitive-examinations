import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PastaDetailWorkspace } from '@/components/questoes/notebooks/pasta-detail-workspace';
import { CardBlockSkeleton } from '@/components/ui/skeleton';
import { measureServerOp } from '@/lib/perf/measure';
import { uuidSchema } from '@/modules/notebooks/schemas';
import { NotebookDomainError, StudyNotebooksService } from '@/modules/notebooks/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Pasta — Questões — Concurso Analytics',
};

async function PastaContent({
  userId,
  folderId,
  createdSeriesCount = 0,
}: {
  userId: string;
  folderId: string;
  createdSeriesCount?: number;
}) {
  const db = await getDb();
  const service = new StudyNotebooksService(db);
  const ctx = { tenantId: userId, userId };

  let folder;
  try {
    folder = await service.getFolderById(ctx, folderId);
  } catch (err) {
    if (err instanceof NotebookDomainError && err.code === 'NOT_FOUND') {
      notFound();
    }
    throw err;
  }

  const [allFolders, notebooks] = await Promise.all([
    service.listFolders(ctx),
    service.listNotebooksWithProgress(ctx, { folderId }),
  ]);

  return (
    <PastaDetailWorkspace
      initialFolder={{ id: folder.id, name: folder.name, icon: folder.icon }}
      allFolders={allFolders.map((f) => ({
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
      createdSeriesCount={createdSeriesCount}
    />
  );
}

export default async function PastaDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ folderId: string }>;
  searchParams: Promise<{ createdSeries?: string }>;
}) {
  return measureServerOp('route:/questoes/pastas/[folderId]', async () => {
    const [{ folderId }, sp] = await Promise.all([params, searchParams]);
    const parsedId = uuidSchema.safeParse(folderId);
    if (!parsedId.success) {
      notFound();
    }

    const createdSeriesCount = sp.createdSeries ? Number(sp.createdSeries) : 0;
    const { user } = await requireUser(`/questoes/pastas/${folderId}`);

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
        <PastaContent
          userId={user.id}
          folderId={parsedId.data}
          createdSeriesCount={
            Number.isFinite(createdSeriesCount) && createdSeriesCount > 0 ? createdSeriesCount : 0
          }
        />
      </Suspense>
    );
  });
}
