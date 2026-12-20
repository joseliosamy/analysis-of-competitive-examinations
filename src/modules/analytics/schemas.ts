import { z } from 'zod';

export const DASHBOARD_STATUS_SCOPES = ['ALL', 'EVALUATED', 'IN_PROGRESS'] as const;
export type DashboardStatusScope = (typeof DASHBOARD_STATUS_SCOPES)[number];

export const SUBJECT_SORT_OPTIONS = [
  'lowest_accuracy',
  'highest_accuracy',
  'most_questions',
  'alphabetical',
] as const;
export type SubjectSortOption = (typeof SUBJECT_SORT_OPTIONS)[number];

export const dashboardFilterSchema = z.object({
  examId: z.string().uuid('ID de prova inválido.').optional(),
  contest: z.string().trim().min(1).max(160).optional(),
  board: z.string().trim().min(1).max(120).optional(),
  subjectId: z.string().uuid('ID de matéria inválido.').optional(),
  statusScope: z.enum(DASHBOARD_STATUS_SCOPES).default('ALL'),
});

export type DashboardFilterInput = z.infer<typeof dashboardFilterSchema>;

export function parseDashboardFiltersFromSearchParams(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
): DashboardFilterInput {
  const getVal = (key: string): string | undefined => {
    if (params instanceof URLSearchParams) {
      const v = params.get(key)?.trim();
      return v && v.length > 0 ? v : undefined;
    }
    const raw = params[key];
    const single = Array.isArray(raw) ? raw[0] : raw;
    const v = single?.trim();
    return v && v.length > 0 ? v : undefined;
  };

  const parsed = dashboardFilterSchema.safeParse({
    examId: getVal('examId'),
    contest: getVal('contest'),
    board: getVal('board'),
    subjectId: getVal('subjectId'),
    statusScope: getVal('statusScope') ?? 'ALL',
  });

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'Parâmetros de filtro inválidos.');
  }

  return parsed.data;
}
