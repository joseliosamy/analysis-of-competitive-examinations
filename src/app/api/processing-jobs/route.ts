import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import {
  createProcessingJobSchema,
  ProcessingJobService,
} from '@/modules/processing/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  try {
    const body = createProcessingJobSchema.parse(await request.json());
    const db = await getDb();
    const service = new ProcessingJobService(db);
    const result = await service.createJob(auth.context.user.id, body);

    return NextResponse.json({ ok: true, data: result }, { status: 201, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Dados do job inválidos.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Não foi possível criar o job.';
    const status = msg.includes('Limite de') ? 429 : 400;
    return NextResponse.json(
      { ok: false, error: { code: status === 429 ? 'QUOTA_EXCEEDED' : 'JOB_CREATE_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
