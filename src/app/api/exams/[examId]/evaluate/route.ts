import { invalidateTenantExamCache } from '@/lib/cache/tags';
import { AssessmentError } from '@/modules/assessment/errors';
import { AssessmentService } from '@/modules/assessment/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { checkRateLimit } from '@/server/security/rate-limit';
import { assessmentOk, handleAssessmentApiError } from '../../_helpers';

export async function POST(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`assessment:evaluate:${auth.context.user.id}`, {
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return handleAssessmentApiError(
      new AssessmentError(
        'RATE_LIMITED',
        429,
        `Limite de avaliações excedido. Aguarde ${rate.retryAfterSeconds}s.`,
        { retryAfterSeconds: rate.retryAfterSeconds },
      ),
    );
  }

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const service = new AssessmentService(db);
    const detail = await service.concludeExamEvaluation(auth.context.user.id, examId);
    invalidateTenantExamCache(auth.context.user.id, examId);
    return assessmentOk({ detail });
  } catch (err) {
    return handleAssessmentApiError(err);
  }
}
