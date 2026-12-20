import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AuthAccountService } from '@/modules/authentication/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request) {
  const authResult = await requireApiUser(request.headers);
  if (!authResult.ok) {
    return authResult.response;
  }

  const db = await getDb();
  const service = new AuthAccountService(db);
  const [profile, activeSessions] = await Promise.all([
    service.getProfile(authResult.context.user.id),
    service.listActiveSessions(authResult.context.user.id),
  ]);

  return NextResponse.json(
    {
      ok: true,
      data: {
        user: profile,
        currentSessionId: authResult.context.session.id,
        activeSessions,
      },
    },
    { status: 200, headers: PRIVATE_HEADERS },
  );
}

export async function PATCH(request: Request) {
  const authResult = await requireApiUser(request.headers);
  if (!authResult.ok) {
    return authResult.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Corpo JSON invalido.' },
      },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  try {
    const db = await getDb();
    const service = new AuthAccountService(db);
    const updated = await service.updateProfileName(authResult.context.user.id, body);
    return NextResponse.json(
      { ok: true, data: updated },
      { status: 200, headers: PRIVATE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Dados invalidos.',
            details: error.issues.map((issue) => ({
              field: issue.path.join('.'),
              message: issue.message,
            })),
          },
        },
        { status: 422, headers: PRIVATE_HEADERS },
      );
    }

    return NextResponse.json(
      {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Nao foi possivel atualizar o perfil.' },
      },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
}
