import { invalidateTenantExamCache } from '@/lib/cache/tags';
import { HistoryError } from '@/modules/history/errors';
import { HistoryService } from '@/modules/history/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { handleHistoryApiError, historyOk } from '../../_helpers';

export async function POST(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`history:reset:${auth.context.user.id}`, {
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleHistoryApiError(
      new HistoryError(
        'RATE_LIMITED',
        429,
        `Muitas operações em sequência. Aguarde ${rate.retryAfterSeconds}s.`,
      ),
    );
  }

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const result = await new HistoryService(db).resetPersonalEvaluation(
      auth.context.user.id,
      examId,
    );
    invalidateTenantExamCache(auth.context.user.id, examId);
    return historyOk({ result });
  } catch (err) {
    return handleHistoryApiError(err);
  }
}
