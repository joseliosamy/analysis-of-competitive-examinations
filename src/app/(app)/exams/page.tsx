import type { Metadata } from 'next';
import { ExamsListView } from '@/components/exams/exams-list-view';
import { AssessmentService } from '@/modules/assessment/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Provas e Avaliações',
};

export default async function ExamsPage() {
  const { user } = await requireUser('/exams');
  const db = await getDb();
  const exams = await new AssessmentService(db).listUserExamsWithSummary(user.id);

  return <ExamsListView exams={exams} />;
}
