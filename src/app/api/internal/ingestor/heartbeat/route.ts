import { NextResponse } from 'next/server';
import { z } from 'zod';
import { RemoteIngestorService } from '@/modules/governance/remote-ingestor.service';
import { workerHeartbeatInputSchema } from '@/modules/governance/remote-ingestor.types';
import { getDb } from '@/server/db';
import { verifyInternalIngestionToken } from '@/server/security/internal-token';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(request: Request) {
  const authError = verifyInternalIngestionToken(request);
  if (authError) return authError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Corpo JSON inválido.' },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }

  try {
    const input = workerHeartbeatInputSchema.parse(body);
    const db = await getDb();
    const service = new RemoteIngestorService(db);
    const result = await service.processWorkerHeartbeat(input);

    return NextResponse.json(result, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Payload de heartbeat inválido.', details: err.issues },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const message = err instanceof Error ? err.message : 'Erro interno no heartbeat.';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_INDEX_HEADERS });
  }
}
