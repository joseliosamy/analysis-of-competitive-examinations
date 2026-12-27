import { createHash } from 'node:crypto';
import { z } from 'zod';
import { normalizeQuestionAnswer, type QuestionType } from '@/modules/assessment/engine';

export type PracticeStatusFilter = 'ALL' | 'UNRESOLVED' | 'INCORRECT' | 'CORRECT';
export type PracticeOutcome = 'CORRECT' | 'INCORRECT' | 'BLANK' | 'VOID';

export const questionBankFilterSchema = z.object({
  questionId: z.string().uuid().optional(),
  publicId: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  q: z.string().trim().max(200).optional(),
  subject: z.string().trim().max(150).optional(),
  topic: z.string().trim().max(200).optional(),
  board: z.string().trim().max(120).optional(),
  year: z.coerce.number().int().min(1980).max(2100).optional(),
  contest: z.string().trim().max(180).optional(),
  position: z.string().trim().max(180).optional(),
  questionType: z.enum(['TRUE_FALSE', 'MULTIPLE_CHOICE']).optional(),
  status: z.enum(['ALL', 'UNRESOLVED', 'INCORRECT', 'CORRECT']).default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type QuestionBankFilterInput = z.infer<typeof questionBankFilterSchema>;

export const submitPracticeAnswerSchema = z.object({
  questionKey: z.string().trim().min(8).max(128),
  answerState: z.enum(['ANSWERED', 'BLANK']),
  selectedAnswer: z.string().trim().max(40).nullable().optional(),
});

export type SubmitPracticeAnswerInput = z.infer<typeof submitPracticeAnswerSchema>;

function normalizeTextForFingerprint(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Gera chave global deterministica para deduplicar a mesma questao importada
 * por multiplos usuarios sem expor IDs privados de provas.
 */
export function computeSharedQuestionKey(input: {
  questionType: string;
  statement: string;
  board: string | null;
  examYear: number | null;
  officialAnswer: string | null;
  isVoid: boolean;
}): string {
  const canonical = [
    input.questionType.trim().toUpperCase(),
    normalizeTextForFingerprint(input.statement),
    normalizeTextForFingerprint(input.board),
    input.examYear ? String(input.examYear) : '',
    input.isVoid ? 'VOID' : (input.officialAnswer ?? '').trim().toUpperCase(),
  ].join('|');

  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 32);
}

/**
 * Extrai apenas a informacao publica de cargo quando registrada no padrao "Cargo(s): ...".
 * Nunca expoe descricoes privadas ou notas pessoais do usuario.
 */
export function extractPublicPosition(description: string | null | undefined): string | null {
  if (!description) return null;
  const match = /^Cargo\(s\):\s*(.+)$/i.exec(description.trim());
  const value = match?.[1]?.trim();
  return value && value.length > 0 ? value : null;
}

export function evaluatePracticeAttempt(input: {
  questionType: QuestionType;
  officialAnswer: string | null;
  isVoid: boolean;
  answerState: 'ANSWERED' | 'BLANK';
  selectedAnswer: string | null | undefined;
}): {
  outcome: PracticeOutcome;
  normalizedSelectedAnswer: string | null;
  normalizedOfficialAnswer: string | null;
} {
  const normalizedOfficial = normalizeQuestionAnswer(input.officialAnswer, input.questionType);

  if (input.isVoid) {
    const normalizedSelected =
      input.answerState === 'ANSWERED'
        ? normalizeQuestionAnswer(input.selectedAnswer, input.questionType)
        : null;
    return {
      outcome: 'VOID',
      normalizedSelectedAnswer: normalizedSelected,
      normalizedOfficialAnswer: null,
    };
  }

  if (input.answerState === 'BLANK') {
    return {
      outcome: 'BLANK',
      normalizedSelectedAnswer: null,
      normalizedOfficialAnswer: normalizedOfficial,
    };
  }

  const normalizedSelected = normalizeQuestionAnswer(input.selectedAnswer, input.questionType);
  if (!normalizedSelected) {
    throw new Error('Informe uma alternativa válida para resolver a questão.');
  }

  const isCorrect = normalizedOfficial !== null && normalizedSelected === normalizedOfficial;
  return {
    outcome: isCorrect ? 'CORRECT' : 'INCORRECT',
    normalizedSelectedAnswer: normalizedSelected,
    normalizedOfficialAnswer: normalizedOfficial,
  };
}
