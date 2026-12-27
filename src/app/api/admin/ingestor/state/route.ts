import { NextResponse } from 'next/server';
import { RemoteIngestorService } from '@/modules/governance/remote-ingestor.service';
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
  const rawLimit = Number(searchParams.get('limit') ?? '15');
  const runsLimit = Number.isFinite(rawLimit) ? rawLimit : 15;

  const db = await getDb();
  const service = new RemoteIngestorService(db);
  const state = await service.getControlState({ runsLimit });

  return NextResponse.json(
    { ok: true, data: state },
    { status: 200, headers: NO_INDEX_HEADERS },
  );
}
