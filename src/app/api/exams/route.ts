import { AssessmentService } from '@/modules/assessment/service';
import { requireApiUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { assessmentOk, handleAssessmentApiError } from './_helpers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser(request.headers, { section: 'provas' });
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const service = new AssessmentService(db);
    const exams = await service.listUserExamsWithSummary(auth.context.user.id);
    return assessmentOk({ exams });
  } catch (err) {
    return handleAssessmentApiError(err);
  }
}
