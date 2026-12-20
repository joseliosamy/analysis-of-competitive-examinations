import { z } from 'zod';
import { EXAM_ORIGIN_TYPES } from '@/modules/imports/contract';

export const HISTORY_PERIODS = [
  'ALL',
  'LAST_7_DAYS',
  'LAST_30_DAYS',
  'LAST_90_DAYS',
  'LAST_6_MONTHS',
  'LAST_12_MONTHS',
  'CUSTOM',
] as const;

export type HistoryPeriod = (typeof HISTORY_PERIODS)[number];

export const HISTORY_VISUAL_STATES = [
  'COMPLETED',
  'IN_PROGRESS',
  'INCOMPLETE',
  'RESULT_UNAVAILABLE',
] as const;

export type HistoryVisualState = (typeof HISTORY_VISUAL_STATES)[number];

export const HISTORY_STATUS_FILTERS = [
  'ALL',
  'COMPLETED',
  'IN_PROGRESS',
  'INCOMPLETE',
  'RESULT_UNAVAILABLE',
] as const;

export type HistoryStatusFilter = (typeof HISTORY_STATUS_FILTERS)[number];

export const HISTORY_SORT_OPTIONS = [
  'RECENT_FIRST',
  'OLDEST_FIRST',
  'ALPHABETICAL',
  'HIGHEST_ACCURACY',
  'LOWEST_ACCURACY',
  'MOST_QUESTIONS',
  'HIGHEST_SCORE',
] as const;

export type HistorySortOption = (typeof HISTORY_SORT_OPTIONS)[number];

export const COMPARISON_METRICS = [
  'OVERALL_ACCURACY',
  'ANSWERED_PRECISION',
  'RESPONSE_RATE',
] as const;

export type ComparisonMetric = (typeof COMPARISON_METRICS)[number];

export const MIN_COMPARE_EXAMS = 2;
export const MAX_COMPARE_EXAMS = 4;

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const historyFilterSchema = z
  .object({
    q: z.string().trim().max(160).optional(),
    period: z.enum(HISTORY_PERIODS).default('ALL'),
    dateFrom: z.string().regex(isoDateRegex, 'Data inicial deve ser YYYY-MM-DD.').optional(),
    dateTo: z.string().regex(isoDateRegex, 'Data final deve ser YYYY-MM-DD.').optional(),
    contest: z.string().trim().min(1).max(160).optional(),
    board: z.string().trim().min(1).max(120).optional(),
    institution: z.string().trim().min(1).max(160).optional(),
    examId: z.string().uuid('Identificador de prova inválido.').optional(),
    originType: z.enum(EXAM_ORIGIN_TYPES).optional(),
    subjectId: z.string().uuid('Identificador de matéria inválido.').optional(),
    status: z.enum(HISTORY_STATUS_FILTERS).default('ALL'),
    minAccuracy: z.number().finite().min(0).max(100).optional(),
    maxAccuracy: z.number().finite().min(0).max(100).optional(),
    includeArchived: z.boolean().default(false),
    sortBy: z.enum(HISTORY_SORT_OPTIONS).default('RECENT_FIRST'),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(50).default(10),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.dateFrom && val.dateTo && val.dateFrom > val.dateTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dateFrom'],
        message: 'A data inicial não pode ser posterior à data final.',
      });
    }
    if (
      val.minAccuracy !== undefined &&
      val.maxAccuracy !== undefined &&
      val.minAccuracy > val.maxAccuracy
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minAccuracy'],
        message: 'O aproveitamento mínimo não pode ser maior que o máximo.',
      });
    }
  });

export type HistoryFilterInput = z.infer<typeof historyFilterSchema>;

export const compareExamsQuerySchema = z
  .object({
    examIds: z
      .array(z.string().uuid('Identificador de prova inválido para comparação.'))
      .min(MIN_COMPARE_EXAMS, `Selecione pelo menos ${MIN_COMPARE_EXAMS} avaliações para comparar.`)
      .max(MAX_COMPARE_EXAMS, `Selecione no máximo ${MAX_COMPARE_EXAMS} avaliações por vez.`),
  })
  .strict()
  .superRefine((val, ctx) => {
    const unique = new Set(val.examIds);
    if (unique.size !== val.examIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['examIds'],
        message: 'Não selecione a mesma avaliação mais de uma vez na comparação.',
      });
    }
  });

export type CompareExamsQueryInput = z.infer<typeof compareExamsQuerySchema>;

export const updateHistoryExamSchema = z
  .object({
    name: z.string().trim().min(2, 'O nome deve ter pelo menos 2 caracteres.').max(200).optional(),
    contestName: z.string().trim().max(160).nullable().optional(),
    board: z.string().trim().max(120).nullable().optional(),
    institution: z.string().trim().max(160).nullable().optional(),
    examYear: z.number().int().min(1980).max(2100).nullable().optional(),
    takenAt: z
      .string()
      .regex(isoDateRegex, 'A data da avaliação deve estar no formato YYYY-MM-DD.')
      .optional(),
    originType: z.enum(EXAM_ORIGIN_TYPES).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    archived: z.boolean().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export type UpdateHistoryExamInput = z.infer<typeof updateHistoryExamSchema>;

export const deleteHistoryExamSchema = z
  .object({
    confirm: z.literal(true, {
      message: 'Confirme explicitamente a exclusão do registro histórico.',
    }),
  })
  .strict();

function readFirst(
  raw: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = raw[key];
  const str = Array.isArray(value) ? value[0] : value;
  const trimmed = str?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function readOptionalNumber(
  raw: Record<string, string | string[] | undefined>,
  key: string,
): number | undefined {
  const s = readFirst(raw, key);
  if (s === undefined) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

export function parseHistoryFiltersFromSearchParams(
  raw: Record<string, string | string[] | undefined>,
): Partial<HistoryFilterInput> {
  const pageRaw = readOptionalNumber(raw, 'page');
  const pageSizeRaw = readOptionalNumber(raw, 'pageSize');
  const minAccRaw = readOptionalNumber(raw, 'minAccuracy');
  const maxAccRaw = readOptionalNumber(raw, 'maxAccuracy');
  const archivedRaw = readFirst(raw, 'includeArchived');

  return {
    q: readFirst(raw, 'q'),
    period: readFirst(raw, 'period') as HistoryPeriod | undefined,
    dateFrom: readFirst(raw, 'dateFrom'),
    dateTo: readFirst(raw, 'dateTo'),
    contest: readFirst(raw, 'contest'),
    board: readFirst(raw, 'board'),
    institution: readFirst(raw, 'institution'),
    examId: readFirst(raw, 'examId'),
    originType: readFirst(raw, 'originType') as HistoryFilterInput['originType'],
    subjectId: readFirst(raw, 'subjectId'),
    status: readFirst(raw, 'status') as HistoryStatusFilter | undefined,
    minAccuracy: minAccRaw,
    maxAccuracy: maxAccRaw,
    includeArchived: archivedRaw === 'true' || archivedRaw === '1',
    sortBy: readFirst(raw, 'sortBy') as HistorySortOption | undefined,
    page: pageRaw !== undefined ? Math.trunc(pageRaw) : undefined,
    pageSize: pageSizeRaw !== undefined ? Math.trunc(pageSizeRaw) : undefined,
  };
}

export function parseCompareExamIdsFromSearchParams(
  raw: Record<string, string | string[] | undefined>,
): string[] {
  const idsParam = raw.ids ?? raw.examIds;
  if (!idsParam) return [];
  const rawList = Array.isArray(idsParam) ? idsParam : [idsParam];
  const splitIds = rawList
    .flatMap((entry) => entry.split(','))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return Array.from(new Set(splitIds));
}
