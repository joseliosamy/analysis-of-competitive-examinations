import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { draftPatchSchema, ProcessingJobService } from '@/modules/processing/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  try {
    const { jobId } = await context.params;
    const body = draftPatchSchema.parse(await request.json());
    const db = await getDb();
    const service = new ProcessingJobService(db);
    const job = await service.updateDraft(auth.context.user.id, jobId, body);

    return NextResponse.json({ ok: true, data: { job } }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Alterações de revisão inválidas.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Não foi possível salvar as alterações.';
    const status = msg.includes('não encontrado') ? 404 : 422;
    return NextResponse.json(
      { ok: false, error: { code: status === 404 ? 'NOT_FOUND' : 'DRAFT_UPDATE_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
