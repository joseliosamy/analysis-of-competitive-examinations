import { NextResponse } from 'next/server';
import { z, ZodError } from 'zod';
import { ProcessingJobService } from '@/modules/processing/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const reextractKeyBodySchema = z
  .object({
    mode: z.enum(['MISSING_ONLY', 'ALL']).default('MISSING_ONLY'),
    bookletHint: z.string().trim().max(120).nullable().optional(),
    positionHint: z.string().trim().max(120).nullable().optional(),
  })
  .optional();

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  try {
    const { jobId } = await context.params;
    let rawBody: unknown = undefined;
    try {
      const text = await request.text();
      rawBody = text ? JSON.parse(text) : undefined;
    } catch {
      rawBody = undefined;
    }
    const body = reextractKeyBodySchema.parse(rawBody);

    const db = await getDb();
    const service = new ProcessingJobService(db);
    const result = await service.reextractOfficialKey(auth.context.user.id, jobId, body);

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Parâmetros inválidos.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Não foi possível reler o gabarito com IA.';
    const status = msg.includes('não encontrado') ? 404 : 422;
    return NextResponse.json(
      { ok: false, error: { code: status === 404 ? 'NOT_FOUND' : 'KEY_REEXTRACT_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
