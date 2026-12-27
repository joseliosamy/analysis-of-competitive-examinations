import type { Metadata } from 'next';
import { QuestoesWorkspace } from '@/components/questoes/questoes-workspace';
import { measureServerOp } from '@/lib/perf/measure';
import {
  decodeQuestionShortCode,
  parseQuestionPublicId,
} from '@/lib/question-short-link';
import { QuestionBankService } from '@/modules/question-bank/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Banco de Questões — Concurso Analytics',
};

interface QuestoesBancoPageProps {
  searchParams: Promise<{ qId?: string | string[] }>;
}

export default async function QuestoesBancoPage({ searchParams }: QuestoesBancoPageProps) {
  return measureServerOp('route:/questoes/banco', async () => {
    const [{ user }, db, resolvedParams] = await Promise.all([
      requireUser('/questoes/banco'),
      getDb(),
      searchParams,
    ]);
    const rawQId = Array.isArray(resolvedParams.qId) ? resolvedParams.qId[0] : resolvedParams.qId;
    const validPublicId = rawQId ? parseQuestionPublicId(rawQId) : null;
    const validQuestionId =
      rawQId && validPublicId === null ? decodeQuestionShortCode(rawQId) : null;

    const service = new QuestionBankService(db);
    const initialData = await service.listQuestions(user.id, {
      publicId: validPublicId ?? undefined,
      questionId: validQuestionId ?? undefined,
      page: 1,
      pageSize: 20,
    });

    return (
      <QuestoesWorkspace
        initialData={initialData}
        initialQuestionId={
          validPublicId !== null
            ? String(validPublicId)
            : (validQuestionId ?? undefined)
        }
      />
    );
  });
}
