import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { uuidSchema } from './schemas';
import { NotebookDomainError } from './service';

export const NOTEBOOKS_API_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function parseUuidOrResponse(rawId: string): string | NextResponse {
  const parsed = uuidSchema.safeParse(rawId);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_ID', message: 'Identificador UUID inválido.' } },
      { status: 400, headers: NOTEBOOKS_API_HEADERS },
    );
  }
  return parsed.data;
}

export function handleNotebooksApiError(err: unknown, fallbackMessage: string): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'INVALID_INPUT',
          message: err.issues[0]?.message ?? 'Dados de entrada inválidos.',
          issues: err.issues,
        },
      },
      { status: 400, headers: NOTEBOOKS_API_HEADERS },
    );
  }
  if (err instanceof NotebookDomainError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
        },
      },
      { status: err.statusCode, headers: NOTEBOOKS_API_HEADERS },
    );
  }
  console.error('[notebooks-api]', err);
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: fallbackMessage,
      },
    },
    { status: 500, headers: NOTEBOOKS_API_HEADERS },
  );
}
