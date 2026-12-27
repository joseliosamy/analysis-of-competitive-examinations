import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { measureServerOp } from '@/lib/perf/measure';
import {
  commentUuidSchema,
  CommunityDomainError,
  QuestionCommunityService,
  updateQuestionCommentSchema,
} from '@/modules/questions/community-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function handleError(err: unknown, fallback: string) {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'INVALID_INPUT', message: err.issues[0]?.message ?? 'Dados inválidos.' },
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
  console.error('[questions-comment-detail-api]', err);
  return NextResponse.json(
    { ok: false, error: { code: 'INTERNAL_ERROR', message: fallback } },
    { status: 500, headers: PRIVATE_HEADERS },
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ questionId: string; commentId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { questionId: rawQid, commentId: rawCid } = await context.params;
  const parsedQid = commentUuidSchema.safeParse(rawQid);
  const parsedCid = commentUuidSchema.safeParse(rawCid);
  if (!parsedQid.success || !parsedCid.success) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_ID', message: 'Identificador inválido.' } },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    const body = updateQuestionCommentSchema.parse(await request.json());
    const comment = await measureServerOp(
      'api:PATCH /api/questions/[questionId]/comments/[commentId]',
      async () => {
        const db = await getDb();
        const service = new QuestionCommunityService(db);
        return service.updateComment(
          { userId: auth.context.user.id, role: auth.context.user.role },
          parsedQid.data,
          parsedCid.data,
          body.content,
        );
      },
    );

    return NextResponse.json(
      { ok: true, data: { comment } },
      { status: 200, headers: PRIVATE_HEADERS },
    );
  } catch (err) {
    return handleError(err, 'Não foi possível editar o comentário.');
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ questionId: string; commentId: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { questionId: rawQid, commentId: rawCid } = await context.params;
  const parsedQid = commentUuidSchema.safeParse(rawQid);
  const parsedCid = commentUuidSchema.safeParse(rawCid);
  if (!parsedQid.success || !parsedCid.success) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_ID', message: 'Identificador inválido.' } },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    const result = await measureServerOp(
      'api:DELETE /api/questions/[questionId]/comments/[commentId]',
      async () => {
        const db = await getDb();
        const service = new QuestionCommunityService(db);
        return service.deleteComment(
          { userId: auth.context.user.id, role: auth.context.user.role },
          parsedQid.data,
          parsedCid.data,
        );
      },
    );

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: PRIVATE_HEADERS });
  } catch (err) {
    return handleError(err, 'Não foi possível excluir o comentário.');
  }
}
