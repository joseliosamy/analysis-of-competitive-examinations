import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { QuestionBankService } from '@/modules/question-bank/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = { 'X-Robots-Tag': 'noindex, nofollow' };

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = (await request.json()) as unknown;
    const db = await getDb();
    const service = new QuestionBankService(db);
    const result = await service.submitAnswer(
      auth.context.user.id,
      body as Parameters<QuestionBankService['submitAnswer']>[1],
    );

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'INVALID_PAYLOAD',
            message: 'Dados da resposta inválidos.',
          },
        },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Não foi possível salvar sua resposta.';
    const status = msg.includes('não encontrada') ? 404 : 400;
    return NextResponse.json(
      { ok: false, error: { code: 'PRACTICE_SAVE_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
