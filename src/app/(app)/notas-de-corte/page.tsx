import type { Metadata } from 'next';
import { NotasDeCorteWorkspace } from '@/components/notas-de-corte/notas-de-corte-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Notas de Corte — Concurso Analytics',
};

export default async function NotasDeCortePage({
  searchParams,
}: {
  searchParams: Promise<{ examId?: string }>;
}) {
  return measureServerOp('route:/notas-de-corte', async () => {
    const [{ user }, resolved, db] = await Promise.all([
      requireUser('/notas-de-corte'),
      searchParams,
      getDb(),
    ]);
    const service = new CutoffSimulatorService(db);
    const [contests, userExams] = await Promise.all([
      service.listContestsCatalog(user.id),
      service.listUserExamsForSimulator(user.id),
    ]);

    return (
      <NotasDeCorteWorkspace
        initialContests={contests}
        initialUserExams={userExams}
        preselectedExamId={resolved.examId ?? null}
      />
    );
  });
}
