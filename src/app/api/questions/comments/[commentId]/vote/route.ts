import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { measureServerOp } from '@/lib/perf/measure';
import {
  commentUuidSchema,
  CommunityDomainError,
  QuestionCommunityService,
  voteQuestionCommentSchema,
} from '@/modules/questions/community-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ commentId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { commentId: rawCid } = await context.params;
  const parsedCid = commentUuidSchema.safeParse(rawCid);
  if (!parsedCid.success) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_ID', message: 'ID de comentário inválido.' } },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    const body = voteQuestionCommentSchema.parse(await request.json());
    const result = await measureServerOp(
      'api:POST /api/questions/comments/[commentId]/vote',
      async () => {
        const db = await getDb();
        const service = new QuestionCommunityService(db);
        return service.voteComment(
          { userId: auth.context.user.id, role: auth.context.user.role },
          parsedCid.data,
          body.vote,
        );
      },
    );

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: PRIVATE_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          ok: false,
          error: { code: 'INVALID_INPUT', message: 'Voto deve ser 1 ou -1.' },
        },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }
    if (err instanceof CommunityDomainError) {
      return NextResponse.json(
        { ok: false, error: { code: err.code, message: err.message } },
        { status: err.statusCode, headers: PRIVATE_HEADERS },
      );
    }
    console.error('[questions-comment-vote-api]', err);
    return NextResponse.json(
      { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Não foi possível registrar o voto.' } },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
}
