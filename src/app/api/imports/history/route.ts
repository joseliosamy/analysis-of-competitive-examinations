import { ImportService } from '@/modules/imports/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleImportApiError, importOk } from '../_helpers';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const limitParam = Number(searchParams.get('limit') ?? '25');
    const limit = Number.isFinite(limitParam) ? limitParam : 25;

    const db = await getDb();
    const service = new ImportService(db);
    const history = await service.listHistory(auth.context.user.id, limit);
    return importOk({ history });
  } catch (err) {
    return handleImportApiError(err);
  }
}
