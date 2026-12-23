import { NextResponse } from 'next/server';
import { AnalyticsError } from '@/modules/analytics/errors';
import { parseDashboardFiltersFromSearchParams } from '@/modules/analytics/schemas';
import { AnalyticsService } from '@/modules/analytics/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { RepositoryValidationError } from '@/server/repositories/base';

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
      filters = parseDashboardFiltersFromSearchParams(searchParams);
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: err instanceof Error ? err.message : 'Parâmetros de filtro inválidos.',
          },
        },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }

    const db = await getDb();
    const service = new AnalyticsService(db);
    const dashboard = await service.getDashboardAnalytics(auth.context.user.id, filters);

    return NextResponse.json(
      { ok: true, data: { dashboard } },
      { status: 200, headers: PRIVATE_HEADERS },
    );
  } catch (err) {
    if (err instanceof AnalyticsError) {
      return NextResponse.json(
        { ok: false, error: { code: err.code, message: err.message } },
        { status: err.statusCode, headers: PRIVATE_HEADERS },
      );
    }
    if (err instanceof RepositoryValidationError) {
      return NextResponse.json(
        { ok: false, error: { code: 'VALIDATION_ERROR', message: err.message } },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Erro interno ao carregar os indicadores do dashboard.',
        },
      },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
}
