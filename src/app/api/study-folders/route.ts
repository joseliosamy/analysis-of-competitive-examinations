import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
} from '@/modules/notebooks/api-helpers';
import { createFolderSchema } from '@/modules/notebooks/schemas';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const includeDeleted = searchParams.get('includeDeleted') === '1';

    const folders = await measureServerOp('route:/api/study-folders:GET', async () => {
      const db = await getDb();
      const service = new StudyNotebooksService(db);
      return service.listFolders(
        { tenantId: auth.context.user.id, userId: auth.context.user.id },
        { includeDeleted },
      );
    });

    return NextResponse.json(
      { ok: true, data: { folders } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível listar as pastas de estudo.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const body = createFolderSchema.parse(await request.json());
    const db = await getDb();
    const service = new StudyNotebooksService(db);
    const folder = await service.createFolder(
      { tenantId: auth.context.user.id, userId: auth.context.user.id },
      body,
    );

    return NextResponse.json(
      { ok: true, data: { folder } },
      { status: 201, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível criar a pasta de estudo.');
  }
}
