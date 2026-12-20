import { AssessmentService } from '@/modules/assessment/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { assessmentOk, handleAssessmentApiError } from '../_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ examId: string }> }) {
  const auth = await requireApiUser(request.headers);
  if (!auth.ok) return auth.response;

  try {
    const { examId } = await context.params;
    const db = await getDb();
    const service = new AssessmentService(db);
    const detail = await service.getExamAssessmentDetail(auth.context.user.id, examId);
    return assessmentOk({ detail });
  } catch (err) {
    return handleAssessmentApiError(err);
  }
}
