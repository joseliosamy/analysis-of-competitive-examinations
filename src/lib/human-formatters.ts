import type { VoidPolicy } from '@/modules/assessment/engine';

/**
 * Traduz valores internos de resposta/gabarito (TRUE/FALSE, A-E) para portugues natural.
 */
export function formatAnswerLabel(
  value: string | null | undefined,
  questionType?: string | null,
): string {
  if (!value) return '—';
  const normalized = value.trim().toUpperCase();
  if (normalized === 'TRUE' || (questionType === 'TRUE_FALSE' && normalized === 'C')) {
    return 'Certo';
  }
  if (normalized === 'FALSE' || (questionType === 'TRUE_FALSE' && normalized === 'E')) {
    return 'Errado';
  }
  return normalized;
}

/**
 * Descreve a regra de pontuacao da prova em linguagem simples para o concurseiro.
 */
export function formatScoringRuleHuman(scoring: {
  pointsPerCorrect: number;
  pointsPerWrong: number;
  pointsPerBlank: number;
  voidPolicy?: VoidPolicy;
}): string {
  const fmt = (n: number) =>
    n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const correctStr = `+${fmt(scoring.pointsPerCorrect)} por acerto`;
  const wrongStr =
    scoring.pointsPerWrong < 0
      ? `${fmt(scoring.pointsPerWrong)} por erro`
      : scoring.pointsPerWrong === 0
        ? 'sem penalidade por erro'
        : `+${fmt(scoring.pointsPerWrong)} por erro`;

  return `${correctStr} · ${wrongStr}`;
}

export function formatVoidPolicyHuman(policy: VoidPolicy): string {
  switch (policy) {
    case 'EXCLUDE_FROM_TOTAL':
      return 'Anuladas fora do cálculo';
    case 'AWARD_ALL':
      return 'Anuladas contam ponto para todos';
    case 'CUSTOM_POINTS':
      return 'Pontuação personalizada em anuladas';
  }
}

export function formatExamStatusHuman(status: string): {
  label: string;
  variant: 'correct' | 'info' | 'pending' | 'neutral';
} {
  switch (status) {
    case 'ANALYZED':
    case 'CORRECTED':
    case 'COMPLETED':
      return { label: 'Concluída', variant: 'correct' };
    case 'INCOMPLETE':
    case 'DRAFT':
    case 'IN_PROGRESS':
      return { label: 'Em andamento', variant: 'neutral' };
    default:
      return { label: 'Em andamento', variant: 'neutral' };
  }
}

export function formatPctHuman(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

export function formatScoreHuman(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Normaliza grafia conhecida de materias sem alterar chaves/IDs de banco.
 */
export function normalizeSubjectDisplayName(name: string | null | undefined): string {
  if (!name || !name.trim()) return 'Sem matéria definida';
  return name.replace(/previdênciário/gi, (match) =>
    match[0] === 'P' ? 'Previdenciário' : 'previdenciário',
  );
}
