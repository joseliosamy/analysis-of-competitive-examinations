import { notFound } from 'next/navigation';
import { ExamAssessmentWorkspace } from '@/components/exams/exam-assessment-workspace';
import { AssessmentError } from '@/modules/assessment/errors';
import { AssessmentService } from '@/modules/assessment/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { RepositoryValidationError } from '@/server/repositories/base';

export const dynamic = 'force-dynamic';

export default async function ExamAssessmentDetailPage(context: {
  params: Promise<{ examId: string }>;
}) {
  const { examId } = await context.params;
  const { user } = await requireUser(`/exams/${examId}`);
  const db = await getDb();

  let detail;
  try {
    detail = await new AssessmentService(db).getExamAssessmentDetail(user.id, examId);
  } catch (err) {
    if (
      (err instanceof AssessmentError && err.statusCode === 404) ||
      err instanceof RepositoryValidationError
    ) {
      notFound();
    }
    throw err;
  }

  return <ExamAssessmentWorkspace initialDetail={detail} />;
}
