import { NextResponse } from 'next/server';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const presetId = parseUuidOrResponse(id);
  if (presetId instanceof NextResponse) return presetId;

  try {
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const result = await service.deletePreset(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      presetId,
    );

    return NextResponse.json(
      { ok: true, data: result },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível excluir o filtro salvo.');
  }
}
