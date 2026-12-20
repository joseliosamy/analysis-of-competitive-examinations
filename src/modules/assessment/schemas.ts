import { z } from 'zod';

export const saveQuestionAnswerSchema = z
  .object({
    answerState: z.enum(['ANSWERED', 'BLANK', 'MISSING']),
    selectedAnswer: z.string().trim().min(1).max(16).nullable().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.answerState === 'ANSWERED' && (!val.selectedAnswer || !val.selectedAnswer.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['selectedAnswer'],
        message: 'Informe a alternativa selecionada quando o estado for ANSWERED.',
      });
    }
    if (val.answerState !== 'ANSWERED' && val.selectedAnswer != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['selectedAnswer'],
        message: 'selectedAnswer deve ser nulo quando o estado for BLANK ou MISSING.',
      });
    }
  });

export type SaveQuestionAnswerInput = z.infer<typeof saveQuestionAnswerSchema>;

export const updateExamScoringSchema = z
  .object({
    pointsPerCorrect: z.number().finite().min(0).max(1000),
    pointsPerWrong: z.number().finite().min(-1000).max(0),
    pointsPerBlank: z.number().finite().min(-1000).max(1000),
    voidPolicy: z.enum(['EXCLUDE_FROM_TOTAL', 'AWARD_ALL', 'CUSTOM_POINTS']),
    allowNegativeScore: z.boolean(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export type UpdateExamScoringInput = z.infer<typeof updateExamScoringSchema>;

export const updateQuestionOfficialKeySchema = z
  .object({
    isVoid: z.boolean(),
    officialAnswer: z.string().trim().min(1).max(16).nullable().optional(),
    voidCustomPoints: z.number().finite().min(0).max(1000).nullable().optional(),
    reason: z.string().trim().min(1).max(500).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export type UpdateQuestionOfficialKeyInput = z.infer<typeof updateQuestionOfficialKeySchema>;
