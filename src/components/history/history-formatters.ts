import type {
  DiagnosticCategory,
  DifficultyTrajectory,
  EvolutionTrendCategory,
} from '@/modules/history/analytics-rules';
import type {
  HistoryPeriod,
  HistorySortOption,
  HistoryVisualState,
} from '@/modules/history/schemas';

export const HISTORY_VISUAL_STATE_META: Record<
  HistoryVisualState,
  {
    label: string;
    variant: 'correct' | 'info' | 'pending' | 'neutral';
    description: string;
  }
> = {
  COMPLETED: {
    label: 'Avaliação concluída',
    variant: 'correct',
    description: 'Avaliação processada com questões válidas e sem pendências.',
  },
  IN_PROGRESS: {
    label: 'Avaliação em andamento',
    variant: 'info',
    description: 'Respostas ainda em preenchimento ou aguardando conclusão da avaliação.',
  },
  INCOMPLETE: {
    label: 'Avaliação incompleta',
    variant: 'pending',
    description: 'Possui questões pendentes (gabarito ou resposta não informada).',
  },
  RESULT_UNAVAILABLE: {
    label: 'Resultado indisponível',
    variant: 'neutral',
    description: 'Não há questões válidas suficientes para calcular aproveitamento.',
  },
};

export const EXAM_ORIGIN_LABELS: Record<string, string> = {
  OFFICIAL_CONTEST: 'Concurso oficial',
  OWN_SIMULATED: 'Simulado próprio',
  THIRD_PARTY_SIMULATED: 'Simulado de terceiros',
  PAST_EXAM: 'Prova anterior',
  CUSTOM_EXAM: 'Caderno personalizado',
};

export const EVALUATION_MODE_LABELS: Record<string, string> = {
  MULTIPLE_CHOICE: 'Múltipla escolha',
  TRUE_FALSE: 'Certo ou errado',
  MIXED: 'Mista',
};

export const HISTORY_PERIOD_LABELS: Record<HistoryPeriod, string> = {
  ALL: 'Todas as datas',
  LAST_7_DAYS: 'Últimos 7 dias',
  LAST_30_DAYS: 'Últimos 30 dias',
  LAST_90_DAYS: 'Últimos 90 dias',
  LAST_6_MONTHS: 'Últimos 6 meses',
  LAST_12_MONTHS: 'Últimos 12 meses',
  CUSTOM: 'Intervalo personalizado',
};

export const HISTORY_SORT_LABELS: Record<HistorySortOption, string> = {
  RECENT_FIRST: 'Mais recentes primeiro',
  OLDEST_FIRST: 'Mais antigas primeiro',
  ALPHABETICAL: 'Ordem alfabética (A–Z)',
  HIGHEST_ACCURACY: 'Maior aproveitamento (%)',
  LOWEST_ACCURACY: 'Menor aproveitamento (%)',
  MOST_QUESTIONS: 'Maior quantidade de questões',
  HIGHEST_SCORE: 'Maior pontuação',
};

export const DIAGNOSTIC_CATEGORY_META: Record<
  DiagnosticCategory,
  {
    label: string;
    variant: 'incorrect' | 'pending' | 'correct' | 'neutral';
  }
> = {
  RECURRING_DIFFICULTY: {
    label: 'Dificuldade recorrente',
    variant: 'incorrect',
  },
  ATTENTION: {
    label: 'Desempenho em atenção',
    variant: 'pending',
  },
  SATISFACTORY: {
    label: 'Desempenho satisfatório',
    variant: 'correct',
  },
  INSUFFICIENT_DATA: {
    label: 'Dados insuficientes',
    variant: 'neutral',
  },
};

export const DIFFICULTY_TRAJECTORY_LABELS: Record<DifficultyTrajectory, string> = {
  PERSISTENT_DIFFICULTY: 'Dificuldade persistente',
  IMPROVED: 'Apresentou melhora',
  REGRESSED: 'Voltou a apresentar queda',
  STABLE_OR_MIXED: 'Estável / oscilação moderada',
  INSUFFICIENT_DATA: 'Sem dados suficientes',
};

export const EVOLUTION_TREND_META: Record<
  EvolutionTrendCategory,
  {
    label: string;
    variant: 'correct' | 'incorrect' | 'info' | 'neutral';
  }
> = {
  IMPROVING: { label: 'Aumento do aproveitamento', variant: 'correct' },
  DECLINING: { label: 'Redução do aproveitamento', variant: 'incorrect' },
  STABLE: { label: 'Desempenho relativamente estável', variant: 'info' },
  INSUFFICIENT_DATA: { label: 'Dados insuficientes para tendência', variant: 'neutral' },
};

export const TRIGGER_REASON_LABELS: Record<string, string> = {
  MANUAL_EVALUATION: 'Avaliação manual',
  CONCLUDE_EVALUATION: 'Conclusão da avaliação',
  CONTROLLED_REEVALUATION: 'Reavaliação controlada',
  ANSWER_UPDATED_AFTER_EVALUATION: 'Resposta alterada pós-avaliação',
  SCORING_RULE_UPDATED: 'Regra de pontuação atualizada',
  QUESTION_OFFICIAL_KEY_UPDATED: 'Gabarito oficial retificado',
  QUESTION_VOID_UPDATED: 'Anulação de questão atualizada',
};

export function formatDeltaPp(deltaPp: number | null): string {
  if (deltaPp === null || !Number.isFinite(deltaPp)) {
    return '—';
  }
  const sign = deltaPp > 0 ? '+' : '';
  return `${sign}${deltaPp.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} p.p.`;
}

export function formatRelativeVariationPct(relPct: number | null): string {
  if (relPct === null || !Number.isFinite(relPct)) {
    return '—';
  }
  const sign = relPct > 0 ? '+' : '';
  return `${sign}${relPct.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}% rel.`;
}

export function formatIsoDatePtBr(isoDate: string | null): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('pt-BR');
}

export function formatIsoDateTimePtBr(isoDateTime: string | null): string {
  if (!isoDateTime) return '—';
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) return isoDateTime;
  return parsed.toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
