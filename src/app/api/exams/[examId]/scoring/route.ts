import { invalidateTenantExamCache } from '@/lib/cache/tags';
import { AssessmentError } from '@/modules/assessment/errors';
import type { UpdateExamScoringInput } from '@/modules/assessment/schemas';
import { AssessmentService } from '@/modules/assessment/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { assessmentOk, handleAssessmentApiError, parseJsonBodyOrError } from '../../_helpers';

export async function PATCH(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`assessment:scoring:${auth.context.user.id}`, {
    maxRequests: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleAssessmentApiError(
      new AssessmentError(
        'RATE_LIMITED',
        429,
        `Limite de alterações excedido. Aguarde ${rate.retryAfterSeconds}s.`,
        { retryAfterSeconds: rate.retryAfterSeconds },
      ),
    );
  }

  const parsedBody = await parseJsonBodyOrError(request);
  if (!parsedBody.ok) return parsedBody.response;

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const service = new AssessmentService(db);
    const detail = await service.updateExamScoringRules(
      auth.context.user.id,
      examId,
      parsedBody.body as UpdateExamScoringInput,
    );
    invalidateTenantExamCache(auth.context.user.id, examId);
    return assessmentOk({ detail });
  } catch (err) {
    return handleAssessmentApiError(err);
  }
}
