import { NextResponse } from 'next/server';
import { ProcessingJobService } from '@/modules/processing/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  const { jobId } = await context.params;
  const { searchParams } = new URL(request.url);
  const includeReview = searchParams.get('includeReview') === '1';
  const db = await getDb();
  const service = new ProcessingJobService(db);

  if (includeReview) {
    const bundle = await service.getJobReviewBundle(auth.context.user.id, jobId);
    if (!bundle) {
      return NextResponse.json(
        { ok: false, error: { code: 'NOT_FOUND', message: 'Job não encontrado.' } },
        { status: 404, headers: NO_INDEX_HEADERS },
      );
    }
    return NextResponse.json({ ok: true, data: bundle }, { status: 200, headers: NO_INDEX_HEADERS });
  }

  const job = await service.getJobStatusForUser(auth.context.user.id, jobId);

  if (!job) {
    return NextResponse.json(
      { ok: false, error: { code: 'NOT_FOUND', message: 'Job não encontrado.' } },
      { status: 404, headers: NO_INDEX_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        job,
        hasDraft: job.hasDraft,
        diagnostics: job.progressJson?.diagnostics ?? null,
      },
    },
    { status: 200, headers: NO_INDEX_HEADERS },
  );
}
