import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  RemoteIngestorNotFoundError,
  RemoteIngestorService,
} from '@/modules/governance/remote-ingestor.service';
import { finishRunInputSchema } from '@/modules/governance/remote-ingestor.types';
import { getDb } from '@/server/db';
import { verifyInternalIngestionToken } from '@/server/security/internal-token';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ runId: string }> },
) {
  const authError = verifyInternalIngestionToken(request);
  if (authError) return authError;

  const { runId } = await context.params;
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
    const input = finishRunInputSchema.parse(body);
    const db = await getDb();
    const service = new RemoteIngestorService(db);
    const result = await service.finishRun(runId, input);

    return NextResponse.json(result, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Payload de finalização inválido.', details: err.issues },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    if (err instanceof RemoteIngestorNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404, headers: NO_INDEX_HEADERS });
    }
    const message = err instanceof Error ? err.message : 'Erro interno ao finalizar execução.';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_INDEX_HEADERS });
  }
}
