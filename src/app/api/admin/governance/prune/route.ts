import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  pruneTelemetryInputSchema,
  TelemetryGovernanceService,
} from '@/modules/governance/service';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  let body: unknown = {};
  try {
    const text = await request.text();
    body = text.trim() ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Corpo JSON inválido.' },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }

  try {
    const input = pruneTelemetryInputSchema.parse(body);
    const db = await getDb();
    const service = new TelemetryGovernanceService(db);
    const result = await service.pruneOldTelemetry(input, { actorUserId: auth.context.user.id });

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: 'Parâmetros de pruning inválidos.', details: err.issues },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const message = err instanceof Error ? err.message : 'Erro interno ao executar pruning.';
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: NO_INDEX_HEADERS },
    );
  }
}
