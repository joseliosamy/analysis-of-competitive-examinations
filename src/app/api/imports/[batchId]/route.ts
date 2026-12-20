import { ImportService } from '@/modules/imports/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleImportApiError, importOk } from '../_helpers';

export async function GET(request: Request, context: { params: Promise<{ batchId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { batchId } = await context.params;
    const db = await getDb();
    const service = new ImportService(db);
    const detail = await service.getBatchDetail(auth.context.user.id, batchId);
    return importOk({ detail });
  } catch (err) {
    return handleImportApiError(err);
  }
}
