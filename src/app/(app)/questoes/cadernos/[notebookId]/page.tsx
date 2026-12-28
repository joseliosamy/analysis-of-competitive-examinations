import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StudyPlayerWorkspace } from '@/components/questoes/notebooks/player/study-player-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import {
  decodeQuestionShortCode,
  parseQuestionPublicId,
} from '@/lib/question-short-link';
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

    const rawQ = sp.q?.trim() ?? '';
    const initialPublicId = rawQ ? (parseQuestionPublicId(rawQ) ?? undefined) : undefined;
    const decodedUuid =
      !initialPublicId && rawQ ? (decodeQuestionShortCode(rawQ) ?? undefined) : undefined;
    const initialQuestionId =
      decodedUuid && uuidSchema.safeParse(decodedUuid).success ? decodedUuid : undefined;

    const auth = await requireUser(
      `/questoes/cadernos/${parsedId.data}${rawQ ? `?q=${encodeURIComponent(rawQ)}` : ''}`,
    );
    const db = await getDb();
    const service = new NotebookPlayerService(db);

    let bootstrap;
    try {
      bootstrap = await service.getNotebookPlayerBootstrap(
        { tenantId: auth.user.id, userId: auth.user.id },
        parsedId.data,
        { initialQuestionId, initialPublicId },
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
