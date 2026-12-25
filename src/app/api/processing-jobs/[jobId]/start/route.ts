import { NextResponse } from 'next/server';
import { ProcessingJobService } from '@/modules/processing/service';
import { WorkerExtractionError } from '@/modules/processing/worker-client';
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
    const job = await service.startJob(auth.context.user.id, jobId);

    return NextResponse.json({ ok: true, data: { job } }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao iniciar processamento do job.';
    const status = msg.includes('não encontrado') ? 404 : 422;
    const diagnostics = err instanceof WorkerExtractionError ? err.diagnostics : null;
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: status === 404 ? 'NOT_FOUND' : 'JOB_START_ERROR',
          message: msg,
          ...(diagnostics ? { diagnostics } : {}),
        },
      },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
