import { NextResponse } from 'next/server';
import { PageAccessService } from '@/modules/analytics/access-service';
import { isAccessWindowKey, type AccessWindowKey } from '@/modules/analytics/access-types';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawWindow = searchParams.get('window');
  if (rawWindow && !isAccessWindowKey(rawWindow)) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'INVALID_WINDOW',
          message: 'Janela temporal inválida. Use: 30m, 1h, 12h, 1d, 7d, 30d ou 365d.',
        },
      },
      { status: 400, headers: NO_CACHE_HEADERS },
    );
  }

  const windowKey: AccessWindowKey = isAccessWindowKey(rawWindow) ? rawWindow : '1d';

  const db = await getDb();
  const service = new PageAccessService(db);
  const summary = await service.getAdminAccessSummary(windowKey);

  return NextResponse.json({ ok: true, data: summary }, { headers: NO_CACHE_HEADERS });
}
