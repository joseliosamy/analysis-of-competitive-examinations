import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
} from '@/modules/notebooks/api-helpers';
import { getQuestionsCatalog } from '@/modules/notebooks/catalog-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const data = await measureServerOp('route:/api/questions/catalog', async () => {
      const db = await getDb();
      return getQuestionsCatalog(db, {
        tenantId: auth.context.user.id,
        userId: auth.context.user.id,
      });
    });

    return NextResponse.json({ ok: true, data }, { status: 200, headers: NOTEBOOKS_API_HEADERS });
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível carregar o catálogo de filtros.');
  }
}
