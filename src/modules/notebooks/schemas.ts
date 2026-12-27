import { z } from 'zod';
import { DIFFICULTY_LEVELS, SPHERE_VALUES } from '@/server/db/schema/notebooks';

export const uuidSchema = z.string().uuid('Identificador UUID inválido.');

export const IncludeExcludeStringSchema = z.object({
  include: z.array(z.string().trim().min(1).max(200)).max(200).default([]),
  exclude: z.array(z.string().trim().min(1).max(200)).max(200).default([]),
});

export const IncludeExcludeNumberSchema = z.object({
  include: z.array(z.number().int().min(1980).max(2100)).max(100).default([]),
  exclude: z.array(z.number().int().min(1980).max(2100)).max(100).default([]),
});

export const RegionFilterObjectSchema = z.object({
  sphere: z.enum(SPHERE_VALUES).optional(),
  stateUf: z
    .string()
    .trim()
    .length(2)
    .transform((v) => v.toUpperCase())
    .optional(),
  municipality: z.string().trim().min(1).max(160).optional(),
});

export const RegionFilterItemSchema = z.union([
  z.string().trim().min(1).max(120),
  RegionFilterObjectSchema,
]);

export const RegionFilterSchema = z.object({
  include: z.array(RegionFilterItemSchema).max(200).default([]),
  exclude: z.array(RegionFilterItemSchema).max(200).default([]),
});

export const FAVORITES_FILTER_VALUES = ['ALL', 'ONLY_FAVORITES', 'EXCLUDE_FAVORITES'] as const;
export const COMMENTARY_FILTER_VALUES = [
  'ANY',
  'HAS_COMMENTARY',
  'HAS_AI_COMMENTARY',
  'HAS_PERSONAL_NOTE',
] as const;
export const QUESTION_TYPE_FILTER_VALUES = ['SINGLE_CHOICE', 'TRUE_FALSE'] as const;
export const EXPECTED_ANSWER_FILTER_VALUES = ['ANY', 'C', 'E'] as const;
export const RESOLUTION_STATUS_FILTER_VALUES = [
  'EXCLUDE_CORRECT',
  'EXCLUDE_WRONG',
  'EXCLUDE_SOLVED',
  'ONLY_UNSOLVED',
  'ONLY_WRONG',
  'ONLY_CORRECT',
  'ONLY_SOLVED',
] as const;

export const NotebookFilterOptionsSchema = z.object({
  removeAnnulled: z.boolean().default(false),
  removeOutdated: z.boolean().default(false),
  commentary: z.enum(COMMENTARY_FILTER_VALUES).default('ANY'),
  difficulties: z.array(z.enum(DIFFICULTY_LEVELS)).default([]),
  questionTypes: z.array(z.enum(QUESTION_TYPE_FILTER_VALUES)).default([]),
  expectedAnswer: z.enum(EXPECTED_ANSWER_FILTER_VALUES).default('ANY'),
  resolutionStatus: z.array(z.enum(RESOLUTION_STATUS_FILTER_VALUES)).default([]),
});

/**
 * Contrato tipado dos 11 filtros de Pastas e Cadernos de Questoes.
 */
export const NotebookFiltersSchema = z.object({
  // 1. Materias / Assuntos (hierarquico recursivo)
  subjects: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  topicNodes: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 2. Bancas (com normalizacao de aliases)
  boards: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 3. Orgaos e Cargos (hierarquico Orgao -> Cargo)
  organs: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  roles: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 4. Anos
  years: IncludeExcludeNumberSchema.default({ include: [], exclude: [] }),
  // 5. Areas (recursivo para pastas-pai)
  areas: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 6. Escolaridade
  educationLevels: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 7. Formacao
  degrees: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 8. Regiao (sphere, state_uf, municipality)
  regions: RegionFilterSchema.default({ include: [], exclude: [] }),
  // 9. Favoritas
  favorites: z.enum(FAVORITES_FILTER_VALUES).default('ALL'),
  // 10. Termos no enunciado e alternativas (case/accent-insensitive)
  statementTerms: IncludeExcludeStringSchema.default({ include: [], exclude: [] }),
  // 11. Opcoes avancadas
  options: NotebookFilterOptionsSchema.default({
    removeAnnulled: false,
    removeOutdated: false,
    commentary: 'ANY',
    difficulties: [],
    questionTypes: [],
    expectedAnswer: 'ANY',
    resolutionStatus: [],
  }),
});

export const NotebookFiltersInputSchema = NotebookFiltersSchema.extend({
  subjects: IncludeExcludeStringSchema.partial().optional(),
  topicNodes: IncludeExcludeStringSchema.partial().optional(),
  boards: IncludeExcludeStringSchema.partial().optional(),
  organs: IncludeExcludeStringSchema.partial().optional(),
  roles: IncludeExcludeStringSchema.partial().optional(),
  years: IncludeExcludeNumberSchema.partial().optional(),
  areas: IncludeExcludeStringSchema.partial().optional(),
  educationLevels: IncludeExcludeStringSchema.partial().optional(),
  degrees: IncludeExcludeStringSchema.partial().optional(),
  regions: RegionFilterSchema.partial().optional(),
  statementTerms: IncludeExcludeStringSchema.partial().optional(),
  options: NotebookFilterOptionsSchema.partial().optional(),
});

export type NotebookFilters = z.infer<typeof NotebookFiltersSchema>;
export type NotebookFiltersInput = z.input<typeof NotebookFiltersInputSchema>;
export type RegionFilterItem = z.infer<typeof RegionFilterItemSchema>;
export type ResolutionStatusFilter = (typeof RESOLUTION_STATUS_FILTER_VALUES)[number];

export const NOTEBOOK_ORDER_BY_VALUES = ['RECENT', 'OLDEST', 'RANDOM', 'SUBJECT'] as const;

export const NotebookGenerationOptionsSchema = z.object({
  limit: z.number().int().min(1).max(5000).optional(),
  orderBy: z.enum(NOTEBOOK_ORDER_BY_VALUES).default('RECENT'),
  seriesChunkSize: z.number().int().min(1).max(500).optional(),
});

export type NotebookGenerationOptions = z.infer<typeof NotebookGenerationOptionsSchema>;
export type NotebookGenerationOptionsInput = z.input<typeof NotebookGenerationOptionsSchema>;

export const createFolderSchema = z.object({
  name: z.string().trim().min(1, 'Nome da pasta obrigatório.').max(120),
  icon: z.string().trim().max(40).nullable().optional(),
});

export const updateFolderSchema = z.object({
  name: z.string().trim().min(1, 'Nome da pasta obrigatório.').max(120).optional(),
  icon: z.string().trim().max(40).nullable().optional(),
});

export const createNotebookSchema = z.object({
  folderId: uuidSchema,
  name: z.string().trim().min(1, 'Nome do caderno obrigatório.').max(160),
  filters: NotebookFiltersSchema.default(() => NotebookFiltersSchema.parse({})),
  generation: NotebookGenerationOptionsSchema.default({ orderBy: 'RECENT' }),
});

export const updateNotebookSchema = z.object({
  name: z.string().trim().min(1, 'Nome do caderno obrigatório.').max(160).optional(),
  folderId: uuidSchema.optional(),
  currentIndex: z.number().int().min(0).optional(),
});

export const restoreNotebookSchema = z.object({
  targetFolderId: uuidSchema.optional(),
});

export const createFilterPresetSchema = z.object({
  name: z.string().trim().min(1, 'Nome do filtro obrigatório.').max(120),
  filters: NotebookFiltersSchema,
});

export const upsertUserQuestionStateSchema = z.object({
  isFavorite: z.boolean().optional(),
  attemptsCount: z.number().int().min(0).optional(),
  correctCount: z.number().int().min(0).optional(),
  lastAnswer: z.string().trim().max(32).nullable().optional(),
  lastIsCorrect: z.boolean().nullable().optional(),
  personalNote: z.string().max(10_000).nullable().optional(),
});

// =============================================================================
// FASE D — AMBIENTE DE RESOLUCAO DE CADERNOS (STUDY PLAYER)
// =============================================================================

export const submitNotebookAnswerSchema = z.object({
  questionId: uuidSchema,
  position: z.number().int().min(0),
  selectedAnswer: z.string().trim().min(1, 'Selecione uma alternativa.').max(16),
});

export const updateNotebookProgressSchema = z.object({
  currentIndex: z.number().int().min(0),
});

export const updateNotebookQuestionStateSchema = z.object({
  questionId: uuidSchema,
  isFavorite: z.boolean().optional(),
  personalNote: z.string().max(10_000).nullable().optional(),
});

export const generateAiCommentarySchema = z.object({
  questionId: uuidSchema,
});

export const createWrongQuestionsNotebookSchema = z.object({
  name: z.string().trim().min(1, 'Nome do caderno obrigatório.').max(160).optional(),
  folderId: uuidSchema.optional(),
});

export type SubmitNotebookAnswerInput = z.infer<typeof submitNotebookAnswerSchema>;
export type UpdateNotebookProgressInput = z.infer<typeof updateNotebookProgressSchema>;
export type UpdateNotebookQuestionStateInput = z.infer<typeof updateNotebookQuestionStateSchema>;
export type GenerateAiCommentaryInput = z.infer<typeof generateAiCommentarySchema>;
export type CreateWrongQuestionsNotebookInput = z.infer<typeof createWrongQuestionsNotebookSchema>;
