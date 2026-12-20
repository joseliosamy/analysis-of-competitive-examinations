import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { HistoryDetailWorkspace } from '@/components/history/history-detail-workspace';
import { AssessmentError } from '@/modules/assessment/errors';
import { HistoryError } from '@/modules/history/errors';
import { HistoryService } from '@/modules/history/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';
import { RepositoryValidationError } from '@/server/repositories/base';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Detalhamento Histórico da Avaliação',
};

export default async function HistoryExamDetailPage(context: {
  params: Promise<{ examId: string }>;
}) {
  const { examId } = await context.params;
  const { user } = await requireUser(`/history/${examId}`);
  const db = await getDb();

  let record;
  try {
    record = await new HistoryService(db).getHistoryExamDetail(user.id, examId);
  } catch (err) {
    if (
      (err instanceof AssessmentError && err.statusCode === 404) ||
      (err instanceof HistoryError && err.statusCode === 404) ||
      err instanceof RepositoryValidationError
    ) {
      notFound();
    }
    throw err;
  }

  return <HistoryDetailWorkspace initialRecord={record} />;
}
