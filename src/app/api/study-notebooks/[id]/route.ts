import { NextResponse } from 'next/server';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { updateNotebookSchema } from '@/modules/notebooks/schemas';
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
  const notebookId = parseUuidOrResponse(id);
  if (notebookId instanceof NextResponse) return notebookId;

  try {
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const notebook = await service.getNotebookById(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      notebookId,
    );

    return NextResponse.json(
      { ok: true, data: { notebook } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível carregar o caderno.');
  }
}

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
    const body = updateNotebookSchema.parse(await request.json());
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const notebook = await service.updateNotebook(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      notebookId,
      body,
    );

    return NextResponse.json(
      { ok: true, data: { notebook } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível atualizar o caderno.');
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const notebookId = parseUuidOrResponse(id);
  if (notebookId instanceof NextResponse) return notebookId;

  try {
    const { searchParams } = new URL(request.url);
    const permanent = searchParams.get('permanent') === 'true';
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const ctx = { tenantId: auth.context.user.id, userId: auth.context.user.id };
    const result = permanent
      ? await service.permanentlyDeleteNotebook(ctx, notebookId)
      : await service.softDeleteNotebook(ctx, notebookId);

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(
      err,
      'Não foi possível excluir o caderno.',
    );
  }
}
