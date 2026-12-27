import { NextResponse } from 'next/server';
import { TelemetryGovernanceService } from '@/modules/governance/service';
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
  const rawRetention = Number(searchParams.get('retentionDays') ?? '90');
  const retentionDays = Number.isFinite(rawRetention) ? rawRetention : 90;

  const db = await getDb();
  const service = new TelemetryGovernanceService(db);
  const summary = await service.getGitOpsHealthSummary(retentionDays);

  return NextResponse.json(
    { ok: true, data: summary },
    { status: 200, headers: NO_INDEX_HEADERS },
  );
}
