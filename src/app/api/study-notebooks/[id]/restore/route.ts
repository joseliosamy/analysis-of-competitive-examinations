import { NextResponse } from 'next/server';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { restoreNotebookSchema } from '@/modules/notebooks/schemas';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const notebookId = parseUuidOrResponse(id);
  if (notebookId instanceof NextResponse) return notebookId;

  try {
    const rawBody = await request.json().catch(() => ({}));
    const body = restoreNotebookSchema.parse(rawBody ?? {});
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const notebook = await service.restoreNotebook(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      notebookId,
      body.targetFolderId,
    );

    return NextResponse.json(
      { ok: true, data: { notebook } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível restaurar o caderno.');
  }
}
