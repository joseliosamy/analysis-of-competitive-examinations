import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const folderId = parseUuidOrResponse(id);
  if (folderId instanceof NextResponse) return folderId;

  try {
    const performance = await measureServerOp(
      'route:/api/study-folders/[id]/performance',
      async () => {
        const db = await getDb();
        const service = new StudyNotebooksService(db);
        return service.getFolderPerformance(
          { tenantId: auth.context.user.id, userId: auth.context.user.id },
          folderId,
        );
      },
    );

    return NextResponse.json(
      { ok: true, data: performance },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível carregar o desempenho da pasta.');
  }
}
