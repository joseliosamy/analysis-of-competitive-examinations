import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { ProcessingJobService, updateAnswersSchema } from '@/modules/processing/service';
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
    const body = updateAnswersSchema.parse(await request.json());
    const db = await getDb();
    const service = new ProcessingJobService(db);
    const result = await service.updateAnswers(auth.context.user.id, jobId, body);

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Formato de respostas inválido.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Não foi possível atualizar as respostas.';
    const status = msg.includes('não encontrado') ? 404 : 422;
    return NextResponse.json(
      { ok: false, error: { code: status === 404 ? 'NOT_FOUND' : 'ANSWERS_UPDATE_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
