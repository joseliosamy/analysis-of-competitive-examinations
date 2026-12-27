import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StudyPlayerWorkspace } from '@/components/questoes/notebooks/player/study-player-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { NotebookPlayerService } from '@/modules/notebooks/player-service';
import { uuidSchema } from '@/modules/notebooks/schemas';
import { NotebookDomainError } from '@/modules/notebooks/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Resolver Caderno — Questões — Concurso Analytics',
};

export default async function CadernoPlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ notebookId: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  return measureServerOp('route:/questoes/cadernos/[notebookId]', async () => {
    const [{ notebookId }, sp] = await Promise.all([params, searchParams]);
    const parsedId = uuidSchema.safeParse(notebookId);
    if (!parsedId.success) {
      notFound();
    }

    const parsedQuestionId = sp.q ? uuidSchema.safeParse(sp.q) : null;
    const initialQuestionId = parsedQuestionId?.success ? parsedQuestionId.data : undefined;

    const auth = await requireUser(`/questoes/cadernos/${parsedId.data}`);
    const db = await getDb();
    const service = new NotebookPlayerService(db);

    let bootstrap;
    try {
      bootstrap = await service.getNotebookPlayerBootstrap(
        { tenantId: auth.user.id, userId: auth.user.id },
        parsedId.data,
        { initialQuestionId },
      );
    } catch (err) {
      if (err instanceof NotebookDomainError && err.code === 'NOT_FOUND') {
        notFound();
      }
      throw err;
    }

    return <StudyPlayerWorkspace initialData={bootstrap} />;
  });
}
