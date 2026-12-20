import type { Metadata } from 'next';
import { SimulatorWorkspace } from '@/components/simulator/simulator-workspace';
import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Simulador de Nota de Corte',
};

export default async function SimulatorPage(context: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireUser('/simulator');
  const rawParams = await context.searchParams;
  const rawExamId = Array.isArray(rawParams.examId) ? rawParams.examId[0] : rawParams.examId;
  const preselectedExamId = rawExamId && rawExamId.trim().length > 0 ? rawExamId.trim() : null;

  const db = await getDb();
  const service = new CutoffSimulatorService(db);
  const [contests, userExams, importHistory] = await Promise.all([
    service.listContestsCatalog(user.id),
    service.listUserExamsForSimulator(user.id),
    service.listImportHistory(user.id),
  ]);

  return (
    <SimulatorWorkspace
      initialContests={contests}
      initialUserExams={userExams}
      initialImportHistory={importHistory}
      preselectedExamId={preselectedExamId}
    />
  );
}
