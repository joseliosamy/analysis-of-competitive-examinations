import type { Metadata } from 'next';
import { MinhasProvasWorkspace } from '@/components/provas/minhas-provas-workspace';
import { AssessmentService } from '@/modules/assessment/service';
import { HistoryService } from '@/modules/history/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Minhas Provas — Concurso Analytics',
};

export default async function MinhasProvasPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { user } = await requireUser('/provas');
  const resolved = await searchParams;
  const db = await getDb();
  const assessmentService = new AssessmentService(db);
  const historyService = new HistoryService(db);

  const [exams, historyOverview] = await Promise.all([
    assessmentService.listUserExamsWithSummary(user.id),
    historyService.getHistoryOverview(user.id, {}),
  ]);

  return (
    <MinhasProvasWorkspace
      initialExams={exams}
      initialEvolution={historyOverview.evolution}
      initialTab={resolved.tab === 'evolucao' ? 'evolucao' : 'lista'}
    />
  );
}
