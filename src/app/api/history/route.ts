import { parseHistoryFiltersFromSearchParams } from '@/modules/history/schemas';
import { HistoryService } from '@/modules/history/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { handleHistoryApiError, historyOk } from './_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const rawParams: Record<string, string | undefined> = {};
    for (const [k, v] of url.searchParams.entries()) {
      rawParams[k] = v;
    }

    const filters = parseHistoryFiltersFromSearchParams(rawParams);
    const db = await getDb();
    const overview = await new HistoryService(db).getHistoryOverview(auth.context.user.id, filters);

    return historyOk({ overview });
  } catch (err) {
    return handleHistoryApiError(err);
  }
}
