import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { TaxonomyError } from '@/modules/taxonomy/errors';
import { RepositoryValidationError } from '@/server/repositories/base';

export const TAXONOMY_PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: TAXONOMY_PRIVATE_HEADERS });
}

export async function parseJsonBody(
  request: Request,
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  try {
    const body = await request.json();
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Corpo JSON invalido.' },
        },
        { status: 400, headers: TAXONOMY_PRIVATE_HEADERS },
      ),
    };
  }
}

export function handleTaxonomyRouteError(error: unknown): NextResponse {
  if (error instanceof TaxonomyError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.meta ? { meta: error.meta } : {}),
        },
      },
      { status: error.httpStatus, headers: TAXONOMY_PRIVATE_HEADERS },
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: error.issues[0]?.message ?? 'Dados invalidos.',
          details: error.issues.map((issue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        },
      },
      { status: 422, headers: TAXONOMY_PRIVATE_HEADERS },
    );
  }

  if (error instanceof RepositoryValidationError) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: error.message },
      },
      { status: 400, headers: TAXONOMY_PRIVATE_HEADERS },
    );
  }

  console.error('[taxonomy-api] Erro inesperado:', error instanceof Error ? error.name : 'unknown');
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Nao foi possivel processar a operacao na taxonomia.',
      },
    },
    { status: 500, headers: TAXONOMY_PRIVATE_HEADERS },
  );
}
