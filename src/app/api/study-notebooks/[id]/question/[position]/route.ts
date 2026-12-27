import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { NotebookPlayerService } from '@/modules/notebooks/player-service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; position: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id, position: rawPosition } = await context.params;
  const notebookId = parseUuidOrResponse(id);
  if (notebookId instanceof NextResponse) return notebookId;

  const position = Number(rawPosition);
  if (!Number.isInteger(position) || position < 0) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_POSITION', message: 'Posição inválida.' } },
      { status: 400, headers: NOTEBOOKS_API_HEADERS },
    );
  }

  try {
    const question = await measureServerOp(
      'api:GET /api/study-notebooks/[id]/question/[position]',
      async () => {
        const db = await getDb();
        const service = new NotebookPlayerService(db);
        return service.getQuestionAtPosition(
          { tenantId: auth.context.user.id, userId: auth.context.user.id },
          notebookId,
          position,
        );
      },
    );

    return NextResponse.json(
      { ok: true, data: { question } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível carregar a questão.');
  }
}
