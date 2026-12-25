import { NextResponse } from 'next/server';
import {
  invalidateAdminUsageCache,
  invalidateTaxonomyCache,
  invalidateTenantExamCache,
  invalidateTenantTaxonomyCache,
} from '@/lib/cache/tags';
import { CommitBlockedError, ProcessingJobService } from '@/modules/processing/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  try {
    const { jobId } = await context.params;
    const db = await getDb();
    const service = new ProcessingJobService(db);
    const result = await service.commitJob(auth.context.user.id, jobId);
    invalidateTenantExamCache(auth.context.user.id, result.examId);
    invalidateTenantTaxonomyCache(auth.context.user.id);
    invalidateTaxonomyCache();
    invalidateAdminUsageCache();

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    if (err instanceof CommitBlockedError) {
      console.error('[ConcursoAnalytics][ConfirmBlocked]', err.blockingErrors);
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'BLOCKING_ERRORS_PRESENT',
            message: err.message,
            blocking_errors: err.blockingErrors,
          },
        },
        { status: 422, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Não foi possível confirmar a importação.';
    const status = msg.includes('não encontrado') ? 404 : 422;
    return NextResponse.json(
      { ok: false, error: { code: status === 404 ? 'NOT_FOUND' : 'COMMIT_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
