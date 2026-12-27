import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { QuestionBankService } from '@/modules/question-bank/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = { 'X-Robots-Tag': 'noindex, nofollow' };

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const db = await getDb();
    const service = new QuestionBankService(db);

    const data = await service.listQuestions(auth.context.user.id, {
      questionId: searchParams.get('questionId') ?? undefined,
      publicId: searchParams.get('publicId') ? Number(searchParams.get('publicId')) : undefined,
      q: searchParams.get('q') ?? undefined,
      subject: searchParams.get('subject') ?? undefined,
      topic: searchParams.get('topic') ?? undefined,
      board: searchParams.get('board') ?? undefined,
      year: searchParams.get('year') ? Number(searchParams.get('year')) : undefined,
      contest: searchParams.get('contest') ?? undefined,
      position: searchParams.get('position') ?? undefined,
      questionType:
        (searchParams.get('questionType') as 'TRUE_FALSE' | 'MULTIPLE_CHOICE' | null) ?? undefined,
      status:
        (searchParams.get('status') as 'ALL' | 'UNRESOLVED' | 'INCORRECT' | 'CORRECT' | null) ??
        'ALL',
      page: searchParams.get('page') ? Number(searchParams.get('page')) : 1,
      pageSize: searchParams.get('pageSize') ? Number(searchParams.get('pageSize')) : 20,
    });

    return NextResponse.json({ ok: true, data }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'INVALID_FILTERS',
            message: 'Parâmetros de filtro inválidos.',
          },
        },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'QUESTION_BANK_ERROR',
          message: 'Não foi possível carregar o banco de questões.',
        },
      },
      { status: 500, headers: NO_INDEX_HEADERS },
    );
  }
}
