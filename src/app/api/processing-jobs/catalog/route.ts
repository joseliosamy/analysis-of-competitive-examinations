import { NextResponse } from 'next/server';
import { listSelectableCatalogExams } from '@/modules/processing/catalog-matcher';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'adicionar_prova' });
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const query = searchParams.get('q') ?? undefined;
  const rawLimit = Number(searchParams.get('limit') ?? 20);
  const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 20;

  const db = await getDb();
  const items = await listSelectableCatalogExams(db, auth.context.user.id, { query, limit });

  return NextResponse.json(
    { ok: true, data: { items } },
    { status: 200, headers: NO_INDEX_HEADERS },
  );
}
