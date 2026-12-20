import type { Metadata } from 'next';
import { HistoryCompareWorkspace } from '@/components/history/history-compare-workspace';
import type { ExamComparisonDto } from '@/modules/history/analytics-rules';
import { HistoryError } from '@/modules/history/errors';
import {
  MAX_COMPARE_EXAMS,
  MIN_COMPARE_EXAMS,
  parseCompareExamIdsFromSearchParams,
} from '@/modules/history/schemas';
import { type HistorySelectableExamDto, HistoryService } from '@/modules/history/service';
import { requireUser } from '@/server/auth/session';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Comparação de Provas e Simulados',
};

export default async function HistoryComparePage(context: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireUser('/history/compare');
  const rawParams = await context.searchParams;
  const requestedIds = parseCompareExamIdsFromSearchParams(rawParams).slice(0, MAX_COMPARE_EXAMS);

  const db = await getDb();
  const service = new HistoryService(db);

  let comparison: ExamComparisonDto | null = null;
  let selectableExams: HistorySelectableExamDto[] = [];
  let initialError: string | null = null;
  let effectiveSelectedIds: string[] = requestedIds;

  if (requestedIds.length >= MIN_COMPARE_EXAMS) {
    try {
      const res = await service.compareExams(user.id, requestedIds);
      comparison = res.comparison;
      selectableExams = res.selectableExams;
    } catch (err) {
      initialError =
        err instanceof HistoryError
          ? err.message
          : 'Não foi possível carregar uma ou mais avaliações selecionadas.';
      selectableExams = await service.listSelectableExams(user.id);
      const validSet = new Set(selectableExams.map((e) => e.examId));
      effectiveSelectedIds = requestedIds.filter((id) => validSet.has(id));
    }
  } else {
    selectableExams = await service.listSelectableExams(user.id);
    const validSet = new Set(selectableExams.map((e) => e.examId));
    effectiveSelectedIds = requestedIds.filter((id) => validSet.has(id));
  }

  return (
    <HistoryCompareWorkspace
      initialSelectedIds={effectiveSelectedIds}
      initialComparison={comparison}
      selectableExams={selectableExams}
      initialError={initialError}
    />
  );
}
