import type { Metadata } from 'next';
import { MinhasProvasWorkspace } from '@/components/provas/minhas-provas-workspace';
import { measureServerOp } from '@/lib/perf/measure';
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
  return measureServerOp('route:/provas', async () => {
    const [{ user }, resolved, db] = await Promise.all([
      requireUser('/provas'),
      searchParams,
      getDb(),
    ]);
    const historyService = new HistoryService(db);
    const { exams, evolution } = await historyService.getProvasListAndEvolution(user.id);

    return (
      <MinhasProvasWorkspace
        initialExams={exams}
        initialEvolution={evolution}
        initialTab={resolved.tab === 'evolucao' ? 'evolucao' : 'lista'}
      />
    );
  });
}
