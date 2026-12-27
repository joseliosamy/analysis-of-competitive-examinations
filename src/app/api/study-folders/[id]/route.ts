import { NextResponse } from 'next/server';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { updateFolderSchema } from '@/modules/notebooks/schemas';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const folderId = parseUuidOrResponse(id);
  if (folderId instanceof NextResponse) return folderId;

  try {
    const body = updateFolderSchema.parse(await request.json());
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const folder = await service.updateFolder(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      folderId,
      body,
    );

    return NextResponse.json(
      { ok: true, data: { folder } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível atualizar a pasta.');
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const folderId = parseUuidOrResponse(id);
  if (folderId instanceof NextResponse) return folderId;

  try {
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const result = await service.softDeleteFolder(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      folderId,
    );

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível mover a pasta para a lixeira.');
  }
}
