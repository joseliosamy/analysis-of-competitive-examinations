import { NextResponse } from 'next/server';
import { UsageTelemetryService } from '@/modules/usage/service';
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
  const rawDays = Number(searchParams.get('days') ?? '30');
  const periodDays: 1 | 7 | 30 = rawDays === 1 ? 1 : rawDays === 7 ? 7 : 30;

  const db = await getDb();
  const service = new UsageTelemetryService(db);
  const summary = await service.getDashboardSummary(periodDays);

  return NextResponse.json(
    { ok: true, data: summary },
    { status: 200, headers: NO_INDEX_HEADERS },
  );
}
