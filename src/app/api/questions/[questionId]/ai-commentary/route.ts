import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  commentUuidSchema,
  CommunityDomainError,
  QuestionCommunityService,
} from '@/modules/questions/community-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ questionId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { questionId: rawId } = await context.params;
  const parsedId = commentUuidSchema.safeParse(rawId);
  if (!parsedId.success) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_ID', message: 'ID de questão inválido.' } },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    const result = await measureServerOp(
      'api:POST /api/questions/[questionId]/ai-commentary',
      async () => {
        const db = await getDb();
        const service = new QuestionCommunityService(db);
        return service.getOrGenerateSharedAiCommentary(parsedId.data);
      },
    );

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof CommunityDomainError) {
      return NextResponse.json(
        { ok: false, error: { code: err.code, message: err.message } },
        { status: err.statusCode, headers: PRIVATE_HEADERS },
      );
    }
    console.error('[questions-shared-ai-api]', err);
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Não foi possível gerar o comentário por IA.',
        },
      },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
}
