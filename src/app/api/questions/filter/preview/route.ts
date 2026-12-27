import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
} from '@/modules/notebooks/api-helpers';
import { previewFilteredQuestions } from '@/modules/notebooks/filter-engine';
import { NotebookFiltersSchema } from '@/modules/notebooks/schemas';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const rawBody = (await request.json().catch(() => ({}))) as unknown;
    const filters = NotebookFiltersSchema.parse(
      rawBody && typeof rawBody === 'object' && 'filters' in rawBody
        ? (rawBody as { filters: unknown }).filters
        : rawBody,
    );

    const data = await measureServerOp('route:/api/questions/filter/preview', async () => {
      const db = await getDb();
      return previewFilteredQuestions(
        db,
        {
          tenantId: auth.context.user.id,
          userId: auth.context.user.id,
        },
        filters,
      );
    });

    return NextResponse.json({ ok: true, data }, { status: 200, headers: NOTEBOOKS_API_HEADERS });
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível calcular a prévia dos filtros.');
  }
}
