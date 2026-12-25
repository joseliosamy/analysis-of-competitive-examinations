import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ResultadoProvaWorkspace } from '@/components/provas/resultado-prova-workspace';
import { CardBlockSkeleton, KpiRowSkeleton, Skeleton } from '@/components/ui/skeleton';
import { buildTenantCacheKey, CACHE_TAGS, cachedQuery } from '@/lib/cache/tags';
import { measureServerOp } from '@/lib/perf/measure';
import { AssessmentError } from '@/modules/assessment/errors';
import { AssessmentService } from '@/modules/assessment/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Resultado da Prova — Concurso Analytics',
};

function ResultadoProvaStreamFallback() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando detalhes da prova">
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-3">
          <Skeleton className="h-7 w-72 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
      </div>
      <KpiRowSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <CardBlockSkeleton className="lg:col-span-5" />
        <CardBlockSkeleton className="lg:col-span-7" />
      </div>
    </div>
  );
}

async function ResultadoProvaStreamContent({
  userId,
  examId,
  initialTab,
  initialQuestionNumber,
}: {
  userId: string;
  examId: string;
  initialTab: 'geral' | 'materias' | 'questoes';
  initialQuestionNumber: number | null;
}) {
  let detail;
  try {
    detail = await measureServerOp('route:/provas/[id]', async () => {
      const db = await getDb();
      const service = new AssessmentService(db);
      return cachedQuery(
        () => service.getExamAssessmentDetail(userId, examId),
        buildTenantCacheKey(userId, 'exam-detail', examId),
        {
          tags: [CACHE_TAGS.tenantExamDetail(userId, examId), CACHE_TAGS.tenantExams(userId)],
          revalidate: 120,
        },
      );
    });
  } catch (err) {
    if (err instanceof AssessmentError && err.statusCode === 404) {
      notFound();
    }
    throw err;
  }

  return (
    <ResultadoProvaWorkspace
      initialDetail={detail}
      initialTab={initialTab}
      initialQuestionNumber={initialQuestionNumber}
    />
  );
}

export default async function ResultadoProvaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string; questao?: string }>;
}) {
  const [{ id }, resolved] = await Promise.all([params, searchParams]);
  const { user } = await requireUser(`/provas/${id}`);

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
    <div className="space-y-4">
      <Link
        href="/provas"
        prefetch={true}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        ← Voltar para Minhas Provas
      </Link>
      <Suspense fallback={<ResultadoProvaStreamFallback />}>
        <ResultadoProvaStreamContent
          userId={user.id}
          examId={id}
          initialTab={initialTab}
          initialQuestionNumber={initialQuestionNumber}
        />
      </Suspense>
    </div>
  );
}
