import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { measureServerOp } from '@/lib/perf/measure';
import {
  commentUuidSchema,
  CommunityDomainError,
  createQuestionCommentSchema,
  listCommentsSortSchema,
  QuestionCommunityService,
} from '@/modules/questions/community-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function handleCommunityError(err: unknown, fallback: string) {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'INVALID_INPUT',
          message: err.issues[0]?.message ?? 'Dados inválidos.',
        },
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
  console.error('[questions-comments-api]', err);
  return NextResponse.json(
    { ok: false, error: { code: 'INTERNAL_ERROR', message: fallback } },
    { status: 500, headers: PRIVATE_HEADERS },
  );
}

export async function GET(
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
    const { searchParams } = new URL(request.url);
    const sort = listCommentsSortSchema.parse(searchParams.get('sort') ?? 'top');
    const comments = await measureServerOp(
      'api:GET /api/questions/[questionId]/comments',
      async () => {
        const db = await getDb();
        const service = new QuestionCommunityService(db);
        return service.listComments(
          { userId: auth.context.user.id, role: auth.context.user.role },
          parsedId.data,
          { sort },
        );
      },
    );

    return NextResponse.json(
      { ok: true, data: { comments, total: comments.length } },
      { status: 200, headers: PRIVATE_HEADERS },
    );
  } catch (err) {
    return handleCommunityError(err, 'Não foi possível carregar os comentários.');
  }
}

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
    const body = createQuestionCommentSchema.parse(await request.json());
    const comment = await measureServerOp(
      'api:POST /api/questions/[questionId]/comments',
      async () => {
        const db = await getDb();
        const service = new QuestionCommunityService(db);
        return service.createComment(
          { userId: auth.context.user.id, role: auth.context.user.role },
          parsedId.data,
          body.content,
        );
      },
    );

    return NextResponse.json(
      { ok: true, data: { comment } },
      { status: 201, headers: PRIVATE_HEADERS },
    );
  } catch (err) {
    return handleCommunityError(err, 'Não foi possível publicar o comentário.');
  }
}
