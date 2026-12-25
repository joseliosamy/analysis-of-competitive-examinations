import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ResultadoProvaWorkspace } from '@/components/provas/resultado-prova-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import { AssessmentError } from '@/modules/assessment/errors';
import { AssessmentService } from '@/modules/assessment/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Resultado da Prova — Concurso Analytics',
};

export default async function ResultadoProvaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string; questao?: string }>;
}) {
  return measureServerOp('route:/provas/[id]', async () => {
    const [{ id }, resolved] = await Promise.all([params, searchParams]);
    const [{ user }, db] = await Promise.all([requireUser(`/provas/${id}`), getDb()]);
    const service = new AssessmentService(db);

    let detail;
    try {
      detail = await service.getExamAssessmentDetail(user.id, id);
    } catch (err) {
      if (err instanceof AssessmentError && err.statusCode === 404) {
        notFound();
      }
      throw err;
    }

    const parsedQuestao = resolved.questao ? Number.parseInt(resolved.questao, 10) : NaN;
    const initialQuestionNumber =
      Number.isFinite(parsedQuestao) && parsedQuestao > 0 ? parsedQuestao : null;

    const initialTab =
      initialQuestionNumber !== null
        ? 'questoes'
        : resolved.aba === 'materias'
          ? 'materias'
          : resolved.aba === 'questoes'
            ? 'questoes'
            : 'geral';

    return (
      <ResultadoProvaWorkspace
        initialDetail={detail}
        initialTab={initialTab}
        initialQuestionNumber={initialQuestionNumber}
      />
    );
  });
}
