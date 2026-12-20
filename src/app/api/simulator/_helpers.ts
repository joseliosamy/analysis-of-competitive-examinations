import { NextResponse } from 'next/server';
import { AssessmentError } from '@/modules/assessment/errors';
import { CutoffSimulatorError } from '@/modules/cutoff-simulator/errors';
import { RepositoryValidationError } from '@/server/repositories/base';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function simulatorOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: PRIVATE_HEADERS });
}

export async function parseSimulatorJsonBody(
  request: Request,
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  try {
    const body: unknown = await request.json();
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: { code: 'INVALID_JSON', message: 'Corpo JSON inválido.' } },
        { status: 400, headers: PRIVATE_HEADERS },
      ),
    };
  }
}

export function handleSimulatorApiError(err: unknown) {
  if (err instanceof CutoffSimulatorError || err instanceof AssessmentError) {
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
      { ok: false, error: { code: 'VALIDATION_ERROR', message: err.message } },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Erro interno no simulador de nota de corte.',
      },
    },
    { status: 500, headers: PRIVATE_HEADERS },
  );
}
