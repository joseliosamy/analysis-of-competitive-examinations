import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { invalidateAdminUsageCache } from '@/lib/cache/tags';
import { UsageTelemetryService } from '@/modules/usage/service';
import { updateLimitsConfigSchema } from '@/modules/usage/types';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function PATCH(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const body = updateLimitsConfigSchema.parse(await request.json());
    const db = await getDb();
    const service = new UsageTelemetryService(db);
    const limits = await service.updateLimitsConfig(auth.context.user.id, body);
    invalidateAdminUsageCache();

    return NextResponse.json(
      { ok: true, data: { limits } },
      { status: 200, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'INVALID_PAYLOAD',
            message: err.issues[0]?.message ?? 'Limites inválidos.',
          },
        },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'LIMITS_UPDATE_ERROR',
          message: 'Não foi possível salvar os limites.',
        },
      },
      { status: 500, headers: NO_INDEX_HEADERS },
    );
  }
}
