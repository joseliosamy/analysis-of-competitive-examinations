import { invalidateTenantExamCache } from '@/lib/cache/tags';
import { AssessmentError } from '@/modules/assessment/errors';
import type { UpdateQuestionOfficialKeyInput } from '@/modules/assessment/schemas';
import { AssessmentService } from '@/modules/assessment/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { assessmentOk, handleAssessmentApiError, parseJsonBodyOrError } from '../../../../_helpers';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ examId: string; questionId: string }> },
) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`assessment:official:${auth.context.user.id}`, {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleAssessmentApiError(
      new AssessmentError(
        'RATE_LIMITED',
        429,
        `Muitas atualizações em sequência. Aguarde ${rate.retryAfterSeconds}s.`,
        { retryAfterSeconds: rate.retryAfterSeconds },
      ),
    );
  }

  const parsedBody = await parseJsonBodyOrError(request);
  if (!parsedBody.ok) return parsedBody.response;

  try {
    const { examId, questionId } = await context.params;
    const db = await getDb();
    const service = new AssessmentService(db);
    const detail = await service.updateQuestionOfficialKey(
      auth.context.user.id,
      examId,
      questionId,
      parsedBody.body as UpdateQuestionOfficialKeyInput,
    );
    invalidateTenantExamCache(auth.context.user.id, examId);
    return assessmentOk({ detail });
  } catch (err) {
    return handleAssessmentApiError(err);
  }
}
