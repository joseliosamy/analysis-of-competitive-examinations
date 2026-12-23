import type { ExtendedQuestionType } from '@/server/db/schema/question-bank';
import type { QuestionOutcome, ScoringRuleConfig } from './engine';

export interface ExtendedEvaluationInput {
  questionType: ExtendedQuestionType;
  answerState: 'ANSWERED' | 'BLANK' | 'MISSING' | 'ILLEGIBLE';
  userValue: unknown;
  officialValue: unknown;
  acceptedValues?: unknown[];
  numericTolerance?: number | null;
  numericRange?: { min: number; max: number } | null;
  isVoid: boolean;
  voidCustomPoints?: number | null;
  weight?: number;
}

export interface ExtendedEvaluationResult {
  outcome: QuestionOutcome;
  awardedPoints: number;
  autoGraded: boolean;
  pendingReason: string | null;
}

function normalizeStringToken(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim().toUpperCase();
  if (trimmed === 'C') return 'TRUE';
  if (trimmed === 'E') return 'FALSE';
  return trimmed;
}

function normalizeSet(val: unknown): string[] {
  if (Array.isArray(val)) {
    return Array.from(
      new Set(val.map((item) => normalizeStringToken(item)).filter(Boolean)),
    ).sort();
  }
  if (typeof val === 'string') {
    return Array.from(
      new Set(
        val
          .split(/[,;\s]+/)
          .map((item) => normalizeStringToken(item))
          .filter(Boolean),
      ),
    ).sort();
  }
  return [];
}

/**
 * Avalia questoes nos 9 formatos suportados pelo Contrato JSON v2.0.
 * Mantem calculo puro e deterministico no backend, sem auto-corrigir
 * discursivas ou formatos sem regra objetiva configurada.
 */
export function evaluateExtendedQuestion(
  input: ExtendedEvaluationInput,
  scoring: ScoringRuleConfig,
): ExtendedEvaluationResult {
  const weight = input.weight ?? 1;
  const ptsCorrect = Number(scoring.pointsPerCorrect) * weight;
  const ptsWrong = Number(scoring.pointsPerWrong) * weight;
  const ptsBlank = Number(scoring.pointsPerBlank) * weight;

  if (input.isVoid) {
    let awarded = 0;
    if (scoring.voidPolicy === 'AWARD_ALL') {
      awarded = ptsCorrect;
    } else if (scoring.voidPolicy === 'CUSTOM_POINTS') {
      awarded = input.voidCustomPoints ?? 0;
    }
    return {
      outcome: 'VOID',
      awardedPoints: awarded,
      autoGraded: true,
      pendingReason: null,
    };
  }

  if (input.answerState === 'BLANK') {
    return {
      outcome: 'BLANK',
      awardedPoints: ptsBlank,
      autoGraded: true,
      pendingReason: null,
    };
  }

  if (input.answerState === 'ILLEGIBLE') {
    return {
      outcome: 'PENDING',
      awardedPoints: 0,
      autoGraded: false,
      pendingReason: 'Resposta marcada como ilegível; aguardando revisão manual.',
    };
  }

  if (input.answerState === 'MISSING') {
    return {
      outcome: 'PENDING',
      awardedPoints: 0,
      autoGraded: false,
      pendingReason: 'Resposta do usuário não informada.',
    };
  }

  // Formatos que exigem avaliacao manual / rubrica
  if (
    input.questionType === 'DISCURSIVE' ||
    input.questionType === 'MATCHING' ||
    input.questionType === 'ORDERING' ||
    input.questionType === 'FILL_IN' ||
    input.questionType === 'OTHER'
  ) {
    return {
      outcome: 'PENDING',
      awardedPoints: 0,
      autoGraded: false,
      pendingReason: `Formato ${input.questionType} preservado para avaliação posterior/manual.`,
    };
  }

  if (
    input.officialValue === null ||
    input.officialValue === undefined ||
    input.officialValue === ''
  ) {
    return {
      outcome: 'PENDING',
      awardedPoints: 0,
      autoGraded: false,
      pendingReason: 'Gabarito oficial não informado.',
    };
  }

  if (input.questionType === 'TRUE_FALSE' || input.questionType === 'SINGLE_CHOICE') {
    const userTok = normalizeStringToken(input.userValue);
    const officialTok = normalizeStringToken(input.officialValue);
    const accepted = (input.acceptedValues ?? []).map(normalizeStringToken).filter(Boolean);
    const isMatch = userTok === officialTok || (accepted.length > 0 && accepted.includes(userTok));

    return {
      outcome: isMatch ? 'CORRECT' : 'INCORRECT',
      awardedPoints: isMatch ? ptsCorrect : ptsWrong,
      autoGraded: true,
      pendingReason: null,
    };
  }

  if (input.questionType === 'MULTIPLE_SELECT') {
    const userSet = normalizeSet(input.userValue);
    const officialSet = normalizeSet(input.officialValue);
    const isMatch =
      userSet.length === officialSet.length &&
      userSet.every((val, idx) => val === officialSet[idx]);

    return {
      outcome: isMatch ? 'CORRECT' : 'INCORRECT',
      awardedPoints: isMatch ? ptsCorrect : ptsWrong,
      autoGraded: true,
      pendingReason: null,
    };
  }

  if (input.questionType === 'NUMERIC') {
    const userNum = Number(String(input.userValue).replace(',', '.'));
    if (!Number.isFinite(userNum)) {
      return {
        outcome: 'PENDING',
        awardedPoints: 0,
        autoGraded: false,
        pendingReason: 'Resposta numérica inválida.',
      };
    }

    if (input.numericRange) {
      const inRange = userNum >= input.numericRange.min && userNum <= input.numericRange.max;
      return {
        outcome: inRange ? 'CORRECT' : 'INCORRECT',
        awardedPoints: inRange ? ptsCorrect : ptsWrong,
        autoGraded: true,
        pendingReason: null,
      };
    }

    const officialNum = Number(String(input.officialValue).replace(',', '.'));
    if (!Number.isFinite(officialNum)) {
      return {
        outcome: 'PENDING',
        awardedPoints: 0,
        autoGraded: false,
        pendingReason: 'Gabarito numérico inválido.',
      };
    }

    const tolerance = input.numericTolerance ?? 0;
    const isMatch = Math.abs(userNum - officialNum) <= tolerance + 1e-9;
    return {
      outcome: isMatch ? 'CORRECT' : 'INCORRECT',
      awardedPoints: isMatch ? ptsCorrect : ptsWrong,
      autoGraded: true,
      pendingReason: null,
    };
  }

  return {
    outcome: 'PENDING',
    awardedPoints: 0,
    autoGraded: false,
    pendingReason: 'Formato ainda sem correção automatizada.',
  };
}
