import { NextResponse } from 'next/server';
import { buildCatalogSnapshot } from '@/modules/imports/internal-ingest-service';
import { getDb } from '@/server/db';
import { verifyInternalIngestionToken } from '@/server/security/internal-token';

export const maxDuration = 60;

export async function GET(request: Request) {
  const authError = verifyInternalIngestionToken(request);
  if (authError) return authError;

  try {
    const db = await getDb();
    const snapshot = await buildCatalogSnapshot(db);
    return NextResponse.json(snapshot, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno ao gerar snapshot.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
