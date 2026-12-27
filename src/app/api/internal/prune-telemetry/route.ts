import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  pruneTelemetryInputSchema,
  TelemetryGovernanceService,
} from '@/modules/governance/service';
import { getDb } from '@/server/db';
import { verifyInternalIngestionToken } from '@/server/security/internal-token';

export const maxDuration = 60;

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(request: Request) {
  const authError = verifyInternalIngestionToken(request);
  if (authError) return authError;

  let body: unknown = {};
  try {
    const text = await request.text();
    body = text.trim() ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json(
      { error: 'Corpo JSON inválido.' },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }

  try {
    const input = pruneTelemetryInputSchema.parse(body);
    const db = await getDb();
    const service = new TelemetryGovernanceService(db);
    const result = await service.pruneOldTelemetry(input, { actorUserId: null });

    return NextResponse.json(result, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Parâmetros inválidos.', details: err.issues },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const message = err instanceof Error ? err.message : 'Erro interno no pruning de telemetria.';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_INDEX_HEADERS });
  }
}
