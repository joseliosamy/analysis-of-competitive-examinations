import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import { PlatformQuestionsAnalyticsService } from '@/modules/analytics/platform-questions-service';
import { parsePlatformFiltersFromSearchParams } from '@/modules/analytics/schemas';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'desempenho' });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    let filters;
    try {
      filters = parsePlatformFiltersFromSearchParams(searchParams);
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: err instanceof Error ? err.message : 'Parâmetros inválidos.',
          },
        },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const platform = await measureServerOp(
      'api:GET /api/analytics/platform-questions',
      async () => {
        const db = await getDb();
        const service = new PlatformQuestionsAnalyticsService(db);
        return service.getAnalytics(auth.context.user.id, filters);
      },
    );

    return NextResponse.json(
      { ok: true, data: { platform } },
      { status: 200, headers: PRIVATE_HEADERS },
    );
  } catch (err) {
    console.error('[analytics-platform-questions-api]', err);
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Erro interno ao carregar estatísticas das questões da plataforma.',
        },
      },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
}
