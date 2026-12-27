import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

const BEARER_PREFIX = 'Bearer ';

/**
 * Valida o header `Authorization: Bearer <token>` contra `process.env.INGESTION_API_TOKEN`
 * utilizando comparacao em tempo constante (`crypto.timingSafeEqual`).
 * Retorna `NextResponse` (401 ou 500) em caso de falha, ou `null` quando autenticado.
 */
export function verifyInternalIngestionToken(request: Request): NextResponse | null {
  const configuredToken = process.env.INGESTION_API_TOKEN?.trim();
  if (!configuredToken) {
    return NextResponse.json(
      { error: 'INGESTION_API_TOKEN não configurado no servidor.' },
      { status: 500 },
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith(BEARER_PREFIX)) {
    return NextResponse.json(
      { error: 'Não autorizado: token Bearer ausente ou malformado.' },
      { status: 401 },
    );
  }

  const providedToken = authHeader.slice(BEARER_PREFIX.length).trim();
  if (!providedToken) {
    return NextResponse.json(
      { error: 'Não autorizado: token Bearer vazio.' },
      { status: 401 },
    );
  }

  const expectedBuf = Buffer.from(configuredToken, 'utf8');
  const providedBuf = Buffer.from(providedToken, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return NextResponse.json(
      { error: 'Não autorizado: token inválido.' },
      { status: 401 },
    );
  }

  if (!timingSafeEqual(expectedBuf, providedBuf)) {
    return NextResponse.json(
      { error: 'Não autorizado: token inválido.' },
      { status: 401 },
    );
  }

  return null;
}
