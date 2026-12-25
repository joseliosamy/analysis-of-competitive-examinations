import type { Metadata } from 'next';
import { QuestoesWorkspace } from '@/components/questoes/questoes-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { QuestionBankService } from '@/modules/question-bank/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Banco de Questões — Concurso Analytics',
};

export default async function QuestoesPage() {
  return measureServerOp('route:/questoes', async () => {
    const [{ user }, db] = await Promise.all([requireUser('/questoes'), getDb()]);
    const service = new QuestionBankService(db);
    const initialData = await service.listQuestions(user.id, { page: 1, pageSize: 20 });

    return <QuestoesWorkspace initialData={initialData} />;
  });
}
