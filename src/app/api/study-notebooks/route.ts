import { NextResponse } from 'next/server';
import { measureServerOp } from '@/lib/perf/measure';
import {
  handleNotebooksApiError,
  NOTEBOOKS_API_HEADERS,
  parseUuidOrResponse,
} from '@/modules/notebooks/api-helpers';
import { createNotebookSchema } from '@/modules/notebooks/schemas';
import { StudyNotebooksService } from '@/modules/notebooks/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawFolderId = searchParams.get('folderId');
  let folderId: string | undefined;
  if (rawFolderId) {
    const parsed = parseUuidOrResponse(rawFolderId);
    if (parsed instanceof NextResponse) return parsed;
    folderId = parsed;
  }

  const includeDeleted = searchParams.get('includeDeleted') === '1';
  const onlyDeleted = searchParams.get('onlyDeleted') === '1';

  try {
    const notebooks = await measureServerOp('route:/api/study-notebooks:GET', async () => {
      const db = await getDb();
      const service = new StudyNotebooksService(db);
      return service.listNotebooks(
        { tenantId: auth.context.user.id, userId: auth.context.user.id },
        { folderId, includeDeleted, onlyDeleted },
      );
    });

    return NextResponse.json(
      { ok: true, data: { notebooks } },
      { status: 200, headers: NOTEBOOKS_API_HEADERS },
    );
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível listar os cadernos.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'questoes' });
  if (!auth.ok) return auth.response;

  try {
    const body = createNotebookSchema.parse(await request.json());
    const result = await measureServerOp('route:/api/study-notebooks:POST', async () => {
      const db = await getDb();
      const service = new StudyNotebooksService(db);
      return service.createNotebooksFromFilters(
        { tenantId: auth.context.user.id, userId: auth.context.user.id },
        body,
      );
    });

    return NextResponse.json({ ok: true, data: result }, { status: 201, headers: NOTEBOOKS_API_HEADERS });
  } catch (err) {
    return handleNotebooksApiError(err, 'Não foi possível gerar o(s) caderno(s).');
  }
}
