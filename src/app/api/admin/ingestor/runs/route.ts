import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  RemoteIngestorConflictError,
  RemoteIngestorService,
} from '@/modules/governance/remote-ingestor.service';
import { enqueueRunInputSchema } from '@/modules/governance/remote-ingestor.types';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(request: Request) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Corpo JSON inválido.' },
      { status: 400, headers: NO_INDEX_HEADERS },
    );
  }

  try {
    const input = enqueueRunInputSchema.parse(body);
    const db = await getDb();
    const service = new RemoteIngestorService(db);
    const created = await service.enqueueRun(input, auth.context.user.id);

    return NextResponse.json(
      { ok: true, data: created },
      { status: 201, headers: NO_INDEX_HEADERS },
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: 'Comando ou parâmetros inválidos.', details: err.issues },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    if (err instanceof RemoteIngestorConflictError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: 409, headers: NO_INDEX_HEADERS },
      );
    }
    const message = err instanceof Error ? err.message : 'Erro interno ao enfileirar comando.';
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: NO_INDEX_HEADERS },
    );
  }
}
