import { NextResponse } from 'next/server';
import { ImportError } from '@/modules/imports/errors';
import { RepositoryValidationError } from '@/server/repositories/base';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function importOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: PRIVATE_HEADERS });
}

export function handleImportApiError(err: unknown) {
  if (err instanceof ImportError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode, headers: PRIVATE_HEADERS },
    );
  }

  if (err instanceof RepositoryValidationError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: err.message,
        },
      },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Erro interno ao processar a importação.',
      },
    },
    { status: 500, headers: PRIVATE_HEADERS },
  );
}
