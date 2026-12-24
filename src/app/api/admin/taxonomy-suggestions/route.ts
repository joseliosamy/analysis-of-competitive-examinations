import { NextResponse } from 'next/server';
import { AdminTaxonomySuggestionsService } from '@/modules/taxonomy/admin-suggestions.service';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const db = await getDb();
  const service = new AdminTaxonomySuggestionsService(db);
  const result = await service.list({
    status: searchParams.get('status') || undefined,
    page: searchParams.get('page') || 1,
    pageSize: searchParams.get('pageSize') || 20,
  });

  return NextResponse.json({ ok: true, data: result }, { status: 200, headers: NO_INDEX_HEADERS });
}
