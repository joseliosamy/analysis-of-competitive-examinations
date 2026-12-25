import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { invalidateTaxonomyCache } from '@/lib/cache/tags';
import {
  AdminTaxonomySuggestionsService,
  rejectSuggestionSchema,
} from '@/modules/taxonomy/admin-suggestions.service';
import { requireApiAdmin } from '@/server/auth/session';
import { getDb } from '@/server/db';

const NO_INDEX_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAdmin(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const raw = await request.json().catch(() => ({}));
    const body = rejectSuggestionSchema.parse(raw);
    const db = await getDb();
    const service = new AdminTaxonomySuggestionsService(db);
    const result = await service.reject(auth.context.user.id, id, body.reason);
    invalidateTaxonomyCache();

    return NextResponse.json({ ok: true, data: result }, { status: 200, headers: NO_INDEX_HEADERS });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'Motivo de rejeição inválido.' } },
        { status: 400, headers: NO_INDEX_HEADERS },
      );
    }
    const msg = err instanceof Error ? err.message : 'Falha ao rejeitar sugestão.';
    const status = msg.includes('não encontrada') ? 404 : 422;
    return NextResponse.json(
      { ok: false, error: { code: status === 404 ? 'NOT_FOUND' : 'REJECT_ERROR', message: msg } },
      { status, headers: NO_INDEX_HEADERS },
    );
  }
}
