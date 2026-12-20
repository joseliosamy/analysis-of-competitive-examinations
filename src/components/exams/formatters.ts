import type { QuestionOutcome, VoidPolicy } from '@/modules/assessment/engine';

export function formatPctOrDash(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatScorePtBr(value: number): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const EXAM_STATUS_META: Record<
  string,
  { label: string; variant: 'neutral' | 'pending' | 'correct' | 'info' }
> = {
  DRAFT: { label: 'Rascunho', variant: 'neutral' },
  INCOMPLETE: { label: 'Incompleta', variant: 'pending' },
  ANALYZED: { label: 'Avaliada', variant: 'correct' },
  CORRECTED: { label: 'Recalculada', variant: 'info' },
};

export const VOID_POLICY_LABELS: Record<VoidPolicy, string> = {
  EXCLUDE_FROM_TOTAL: 'Excluir do denominador (0 pts)',
  AWARD_ALL: 'Pontuação integral a todos',
  CUSTOM_POINTS: 'Pontuação personalizada por questão',
};

export const OUTCOME_META: Record<
  QuestionOutcome,
  {
    label: string;
    variant: 'correct' | 'incorrect' | 'blank' | 'void' | 'pending';
  }
> = {
  CORRECT: { label: 'Correta', variant: 'correct' },
  INCORRECT: { label: 'Incorreta', variant: 'incorrect' },
  BLANK: { label: 'Em branco', variant: 'blank' },
  VOID: { label: 'Anulada', variant: 'void' },
  PENDING: { label: 'Pendente', variant: 'pending' },
};
