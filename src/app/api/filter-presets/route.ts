import { NextResponse } from 'next/server';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { createFilterPresetSchema } from '@/modules/notebooks/schemas';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const presets = await service.listPresets({
      tenantId: auth.context.user.id,
      userId: auth.context.user.id,
    });

    return NextResponse.json(
      { ok: true, data: { presets } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível listar os filtros salvos.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const body = createFilterPresetSchema.parse(await request.json());
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const preset = await service.createPreset(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      body,
    );

    return NextResponse.json(
      { ok: true, data: { preset } },
      { status: 201, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível salvar o filtro.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawId = searchParams.get('id') ?? '';
  const presetId = parseUuidOrResponse(rawId);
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
