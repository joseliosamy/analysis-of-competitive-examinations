import { parseCompareExamIdsFromSearchParams } from '@/modules/history/schemas';
import { HistoryService } from '@/modules/history/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleHistoryApiError, historyOk } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const rawParams: Record<string, string | string[] | undefined> = {
      ids: url.searchParams.getAll('ids'),
      examIds: url.searchParams.getAll('examIds'),
    };
    const examIds = parseCompareExamIdsFromSearchParams(rawParams);

    const db = await getDb();
    const result = await new HistoryService(db).compareExams(auth.context.user.id, examIds);
    return historyOk(result);
  } catch (err) {
    return handleHistoryApiError(err);
  }
}
