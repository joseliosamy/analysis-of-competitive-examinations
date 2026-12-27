import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { NotebookPlayerService } from '@/modules/notebooks/player-service';
import { updateNotebookQuestionStateSchema } from '@/modules/notebooks/schemas';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const notebookId = parseUuidOrResponse(id);
  if (notebookId instanceof NextResponse) return notebookId;

  try {
    const body = updateNotebookQuestionStateSchema.parse(await request.json());
    const result = await measureServerOp(
      'api:PATCH /api/study-notebooks/[id]/question-state',
      async () => {
        const db = await getDb();
        const service = new NotebookPlayerService(db);
        return service.updateQuestionState(
          { tenantId: auth.context.user.id, userId: auth.context.user.id },
          notebookId,
          body,
        );
      },
    );

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível atualizar o estado da questão.');
  }
}
