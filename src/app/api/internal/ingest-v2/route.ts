import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import {
  invalidateFilterCatalogCache,
  invalidateTaxonomyCache,
} from '@/lib/cache/tags';
import {
  ingestExamV2,
  InternalIngestValidationError,
} from '@/modules/imports/internal-ingest-service';
import { getDb } from '@/server/db';
import { verifyInternalIngestionToken } from '@/server/security/internal-token';

export const maxDuration = 60;

export async function POST(request: Request) {
  const authError = verifyInternalIngestionToken(request);
  if (authError) return authError;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Corpo JSON inválido ou malformado.' },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const result = await ingestExamV2(db, body);

    invalidateTaxonomyCache();
    invalidateFilterCatalogCache();
    try {
      revalidatePath('/questoes');
    } catch {
      // Ignora apenas fora de contexto de request do Next.js (ex.: testes Vitest).
    }

    return NextResponse.json(
      {
        exam_id: result.exam_id,
        inserted_questions: result.inserted_questions,
        updated_questions: result.updated_questions,
        skipped_questions: result.skipped_questions,
        duration_ms: result.duration_ms,
      },
      {
        status: result.created ? 201 : 200,
        headers: {
          'X-Robots-Tag': 'noindex, nofollow',
        },
      },
    );
  } catch (err) {
    if (err instanceof InternalIngestValidationError) {
      return NextResponse.json(
        {
          error: err.message,
          details: err.details,
        },
        { status: 400 },
      );
    }
    const message = err instanceof Error ? err.message : 'Erro interno ao ingerir prova.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
