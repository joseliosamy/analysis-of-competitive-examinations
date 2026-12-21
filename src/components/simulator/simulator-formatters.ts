import type {
  DataAvailabilityStatus,
  ObservationType,
  ScoreScope,
  SourceCategory,
  SummonsEventType,
  VerificationStatus,
} from '@/modules/cutoff-simulator/contract';
import type { MatchLevel } from '@/modules/cutoff-simulator/simulation-rules';

export const OBSERVATION_TYPE_LABELS: Record<ObservationType, string> = {
  MINIMUM_PASSING_SCORE: 'Nota mínima eliminatória',
  IMMEDIATE_VACANCIES_CUTOFF: 'Corte — Vagas imediatas',
  RESERVE_LIST_CUTOFF: 'Corte — Cadastro de reserva',
  LAST_RANKED: 'Último classificado homologado',
  LAST_SUMMONED: 'Último convocado',
  LAST_APPOINTED: 'Último nomeado',
  LAST_SWORN_IN: 'Último empossado',
  STAGE_REFERENCE: 'Referência de etapa',
  RANKED_COUNT: 'Total de classificados',
  STATE_SUMMARY_CUTOFF: 'Referência estadual agregada (secundária)',
  HISTORICAL_REFERENCE_SCORE: 'Referência histórica',
};

export const SCORE_SCOPE_LABELS: Record<ScoreScope, string> = {
  OBJECTIVE: 'Prova objetiva',
  DISCURSIVE: 'Prova discursiva',
  TITLES: 'Avaliação de títulos',
  PRACTICAL: 'Prova prática',
  FINAL_WEIGHTED: 'Nota final ponderada',
  STAGE_SCORE: 'Pontuação de etapa',
};

export const VERIFICATION_STATUS_META: Record<
  VerificationStatus,
  { label: string; variant: 'correct' | 'info' | 'pending' | 'neutral' | 'void' }
> = {
  OFFICIAL_VERIFIED: { label: 'Oficial verificado', variant: 'correct' },
  OFFICIAL_RECTIFIED: { label: 'Oficial retificado', variant: 'info' },
  OFFICIAL_PRELIMINARY: { label: 'Oficial preliminar', variant: 'pending' },
  SECONDARY: { label: 'Fonte secundária', variant: 'pending' },
  PENDING_REVIEW: { label: 'Pendente de revisão', variant: 'neutral' },
  INCOMPLETE: { label: 'Informação incompleta', variant: 'neutral' },
  SUPERSEDED: { label: 'Supersedido', variant: 'void' },
};

export const SOURCE_CATEGORY_LABELS: Record<SourceCategory, string> = {
  OFFICIAL_DEFINITIVE: 'Fonte oficial definitiva',
  OFFICIAL_PRELIMINARY: 'Fonte oficial preliminar',
  OFFICIAL_RECTIFIED: 'Fonte oficial retificada',
  SECONDARY: 'Fonte secundária',
  ESTIMATED: 'Dado estimado',
  PENDING_VERIFICATION: 'Pendente de verificação',
};

export const AVAILABILITY_LABELS: Record<DataAvailabilityStatus, string> = {
  NOT_RESEARCHED: 'Ainda não pesquisado',
  SEARCHED_NOT_FOUND: 'Pesquisado, sem resultado localizado',
  NOT_PUBLISHED: 'Informação não publicada',
  DOCUMENT_INACCESSIBLE: 'Documento inacessível',
  INSUFFICIENT_DOCUMENT: 'Documento insuficiente',
  VERIFIED_AVAILABLE: 'Dado disponível e verificado',
};

export const MATCH_LEVEL_META: Record<
  MatchLevel,
  { label: string; variant: 'correct' | 'pending' | 'neutral' }
> = {
  EXACT: { label: 'Correspondência oficial exata', variant: 'correct' },
  PARTIAL: { label: 'Referência histórica parcial', variant: 'pending' },
  INSUFFICIENT_DATA: { label: 'Dados insuficientes', variant: 'neutral' },
};

export const SUMMONS_EVENT_LABELS: Record<SummonsEventType, string> = {
  SUMMONS: 'Convocação',
  STAGE_SUMMONS: 'Convocação para etapa posterior',
  INTEREST_CONFIRMATION: 'Confirmação de interesse',
  APPOINTMENT: 'Nomeação',
  SWEARING_IN: 'Posse',
  WITHDRAWAL: 'Desistência oficial',
  ELIMINATION: 'Eliminação posterior',
  RECLASSIFICATION: 'Reclassificação',
  VACANCY_EXPANSION: 'Ampliação de vagas',
  ADDITIONAL_PROVISION: 'Provimento adicional',
  VALIDITY_EXTENSION: 'Prorrogação de validade',
  OTHER: 'Outro evento',
};

export const SUMMONS_SCENARIO_META: Record<
  string,
  { label: string; variant: 'correct' | 'info' | 'pending' | 'neutral' }
> = {
  WITHIN_IMMEDIATE_VACANCIES: {
    label: 'Dentro das vagas imediatas históricas',
    variant: 'correct',
  },
  WITHIN_HISTORICAL_SUMMONS_RANGE: {
    label: 'Fora das imediatas, dentro das convocações históricas',
    variant: 'info',
  },
  BEYOND_LAST_RECORDED_SUMMONS: {
    label: 'Além da última posição convocada registrada',
    variant: 'pending',
  },
  INSUFFICIENT_HISTORY: {
    label: 'Histórico insuficiente para cenário',
    variant: 'neutral',
  },
};

export function formatScoreValue(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
