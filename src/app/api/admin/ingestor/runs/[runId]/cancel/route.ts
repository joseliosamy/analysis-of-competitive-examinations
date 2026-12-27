import { NextResponse } from 'next/server';
import {
  RemoteIngestorNotFoundError,
  RemoteIngestorService,
} from '@/modules/governance/remote-ingestor.service';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ runId: string }> },
) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  const { runId } = await context.params;
  try {
    const db = await getDb();
    const service = new RemoteIngestorService(db);
    const updated = await service.requestCancelRun(runId, auth.context.user.id);

    return NextResponse.json(
      { ok: true, data: updated },
      { status: 200, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    if (err instanceof RemoteIngestorNotFoundError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: 404, headers: NO_INDEX_HEADERS },
      );
    }
    const message = err instanceof Error ? err.message : 'Erro interno ao cancelar execução.';
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: NO_INDEX_HEADERS },
    );
  }
}
