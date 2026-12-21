import type {
  DataAvailabilityStatus,
  ObservationType,
  ScoreScope,
  SourceCategory,
  SummonsEventType,
  VerificationStatus,
} from './contract';

export type MatchLevel = 'EXACT' | 'PARTIAL' | 'INSUFFICIENT_DATA';

export interface ObservationForSimulation {
  id: string;
  contestId: string;
  contestName: string;
  institution: string;
  board: string | null;
  examYear: number;
  roleId: string;
  roleName: string;
  specialty: string | null;
  localityId: string;
  localityName: string;
  scopeLevel: string;
  applicationCitiesNote: string | null;
  modalityId: string;
  modalityCode: string;
  modalityName: string;
  observationType: ObservationType;
  stageName: string;
  scoreScope: ScoreScope;
  scoreValue: number | null;
  maxScore: number | null;
  rankPosition: number | null;
  applicableVacancies: number | null;
  publishedAt: string | null;
  eventDate: string | null;
  verificationStatus: VerificationStatus;
  dataAvailabilityStatus: DataAvailabilityStatus;
  sourceTitle: string | null;
  sourceUrl: string | null;
  sourceCategory: SourceCategory | null;
}

export interface CutoffComparisonResult {
  observation: ObservationForSimulation;
  matchLevel: MatchLevel;
  matchReasons: string[];
  pointDifference: number | null; // userScore - referenceScore (same scale only)
  relation: 'ABOVE' | 'BELOW' | 'EQUAL' | 'NEAR' | 'NOT_COMPARABLE';
  objectiveInterpretation: string;
}

export const NEAR_CUTOFF_TOLERANCE_PCT_OF_MAX = 0.02; // 2% da escala maxima

/**
 * Classifica o grau de compatibilidade entre a consulta do usuario e uma observacao historica (§9.3 / §10.4).
 * Jamais retorna percentual arbitrario de confianca.
 */
export function classifySimulationMatch(params: {
  userScoreScope: ScoreScope;
  userMaxScore: number | null;
  requestedContestId: string | null;
  requestedRoleId: string | null;
  requestedLocalityId: string | null;
  requestedModalityId: string | null;
  obs: ObservationForSimulation;
}): { matchLevel: MatchLevel; reasons: string[] } {
  const { obs } = params;
  const reasons: string[] = [];

  if (obs.scoreValue === null || obs.dataAvailabilityStatus !== 'VERIFIED_AVAILABLE') {
    return {
      matchLevel: 'INSUFFICIENT_DATA',
      reasons: ['A referência histórica não possui pontuação verificada disponível.'],
    };
  }

  if (obs.scoreScope !== params.userScoreScope) {
    return {
      matchLevel: 'INSUFFICIENT_DATA',
      reasons: [
        `Escopo incompatível: a nota informada é ${params.userScoreScope}, enquanto a referência histórica é ${obs.scoreScope}.`,
      ],
    };
  }

  if (
    params.userMaxScore !== null &&
    obs.maxScore !== null &&
    Math.abs(params.userMaxScore - obs.maxScore) > 0.01
  ) {
    return {
      matchLevel: 'INSUFFICIENT_DATA',
      reasons: [
        `Escala máxima incompatível: nota informada sobre ${params.userMaxScore} pts vs referência sobre ${obs.maxScore} pts.`,
      ],
    };
  }

  const exactContest = !params.requestedContestId || obs.contestId === params.requestedContestId;
  const exactRole = !params.requestedRoleId || obs.roleId === params.requestedRoleId;
  const exactLocality =
    !params.requestedLocalityId || obs.localityId === params.requestedLocalityId;
  const exactModality =
    !params.requestedModalityId || obs.modalityId === params.requestedModalityId;
  const isOfficial =
    obs.verificationStatus === 'OFFICIAL_VERIFIED' ||
    obs.verificationStatus === 'OFFICIAL_RECTIFIED';

  if (exactContest && exactRole && exactLocality && exactModality && isOfficial) {
    reasons.push(
      'Mesmo concurso, cargo, localidade, modalidade e escopo de pontuação com fonte oficial verificada.',
    );
    return { matchLevel: 'EXACT', reasons };
  }

  if (!exactContest) reasons.push('Referência de outra edição ou concurso.');
  if (!exactRole) reasons.push('Referência de cargo distinto.');
  if (!exactLocality) reasons.push('Referência de outra localidade/lotação.');
  if (!exactModality) reasons.push('Referência de outra modalidade de concorrência.');
  if (!isOfficial) {
    reasons.push(
      `Situação documental não definitiva (${obs.verificationStatus}). Use apenas como referência parcial.`,
    );
  }

  return { matchLevel: 'PARTIAL', reasons };
}

const OBSERVATION_OBJECTIVE_LABEL: Record<ObservationType, string> = {
  MINIMUM_PASSING_SCORE: 'nota mínima eliminatória do edital',
  IMMEDIATE_VACANCIES_CUTOFF: 'nota de corte histórica das vagas imediatas',
  RESERVE_LIST_CUTOFF: 'nota de corte histórica da lista de espera / cadastro de reserva',
  LAST_RANKED: 'nota do último candidato classificado homologado',
  LAST_SUMMONED: 'nota do último candidato convocado',
  LAST_APPOINTED: 'nota do último candidato nomeado',
  LAST_SWORN_IN: 'nota do último candidato empossado',
  STAGE_REFERENCE: 'nota de referência da etapa',
  RANKED_COUNT: 'contagem de candidatos classificados',
  STATE_SUMMARY_CUTOFF: 'nota de referência estadual agregada (fonte secundária)',
  HISTORICAL_REFERENCE_SCORE: 'pontuação de referência histórica',
};

export function compareUserScoreWithObservation(params: {
  userScore: number;
  userMaxScore: number | null;
  userScoreScope: ScoreScope;
  requestedContestId: string | null;
  requestedRoleId: string | null;
  requestedLocalityId: string | null;
  requestedModalityId: string | null;
  obs: ObservationForSimulation;
}): CutoffComparisonResult {
  const { matchLevel, reasons } = classifySimulationMatch(params);
  const { obs, userScore } = params;
  const refLabel = OBSERVATION_OBJECTIVE_LABEL[obs.observationType];

  if (matchLevel === 'INSUFFICIENT_DATA' || obs.scoreValue === null) {
    return {
      observation: obs,
      matchLevel: 'INSUFFICIENT_DATA',
      matchReasons: reasons,
      pointDifference: null,
      relation: 'NOT_COMPARABLE',
      objectiveInterpretation:
        reasons[0] ?? 'Os dados encontrados não permitem uma comparação confiável.',
    };
  }

  const diff = Math.round((userScore - obs.scoreValue) * 100) / 100;
  const cleanDiff = Object.is(diff, -0) ? 0 : diff;
  const tolerance =
    obs.maxScore !== null ? Math.max(0.5, obs.maxScore * NEAR_CUTOFF_TOLERANCE_PCT_OF_MAX) : 1.0;

  let relation: CutoffComparisonResult['relation'];
  let interpretation: string;

  const absStr = Math.abs(cleanDiff).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (cleanDiff === 0) {
    relation = 'EQUAL';
    interpretation = `Sua nota coincidiu exatamente com a ${refLabel} (${obs.scoreValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pts). Critérios de desempate não são avaliados nesta comparação.`;
  } else if (cleanDiff > 0) {
    relation = cleanDiff <= tolerance ? 'NEAR' : 'ABOVE';
    interpretation =
      obs.observationType === 'MINIMUM_PASSING_SCORE'
        ? `Sua nota ficou ${absStr} pts acima da ${refLabel}. Atingir a nota mínima não significa classificação dentro das vagas.`
        : `Sua nota ficou ${absStr} pts acima da ${refLabel}. Isso reflete apenas a comparação histórica, não garantia de aprovação em outro concurso.`;
  } else {
    relation = Math.abs(cleanDiff) <= tolerance ? 'NEAR' : 'BELOW';
    interpretation =
      obs.observationType === 'IMMEDIATE_VACANCIES_CUTOFF'
        ? `Sua nota ficou ${absStr} pts abaixo da ${refLabel}. Isso não indica necessariamente eliminação nem impossibilidade de integrar cadastro de reserva.`
        : `Sua nota ficou ${absStr} pts abaixo da ${refLabel}.`;
  }

  return {
    observation: obs,
    matchLevel,
    matchReasons: reasons,
    pointDifference: cleanDiff,
    relation,
    objectiveInterpretation: interpretation,
  };
}

export interface ScoreDistributionPoint {
  rankPosition: number;
  scoreValue: number;
}

export interface RankEstimationResult {
  available: boolean;
  sampleSize: number;
  estimatedRankMin: number | null;
  estimatedRankMax: number | null;
  highestDistributionScore: number | null;
  lowestDistributionScore: number | null;
  message: string;
  disclaimer: string;
}

/**
 * Estimativa de faixa de classificacao (Nivel 2 — §12).
 * Estritamente recusada quando nao existe distribuicao anonimizada real suficiente.
 */
export function estimateRankRangeFromDistribution(
  userScore: number,
  points: ScoreDistributionPoint[],
): RankEstimationResult {
  const disclaimer =
    'A faixa estimada baseia-se exclusivamente nos registros anonimizados da lista histórica selecionada e não constitui classificação oficial nem aplica critérios legais de desempate.';

  if (points.length < 3) {
    return {
      available: false,
      sampleSize: points.length,
      estimatedRankMin: null,
      estimatedRankMax: null,
      highestDistributionScore: null,
      lowestDistributionScore: null,
      message:
        'Não há distribuição histórica de notas suficiente para estimar uma faixa de classificação. Uma nota de corte isolada não permite calcular posição.',
      disclaimer,
    };
  }

  const sorted = [...points].sort((a, b) => a.rankPosition - b.rankPosition);
  const highest = Math.max(...sorted.map((p) => p.scoreValue));
  const lowest = Math.min(...sorted.map((p) => p.scoreValue));

  // Empates exatos na lista
  const exactMatches = sorted.filter((p) => Math.abs(p.scoreValue - userScore) < 0.0001);
  if (exactMatches.length > 0) {
    const minPos = Math.min(...exactMatches.map((p) => p.rankPosition));
    const maxPos = Math.max(...exactMatches.map((p) => p.rankPosition));
    return {
      available: true,
      sampleSize: sorted.length,
      estimatedRankMin: minPos,
      estimatedRankMax: maxPos,
      highestDistributionScore: highest,
      lowestDistributionScore: lowest,
      message:
        minPos === maxPos
          ? `Com a pontuação informada, sua posição estimada estaria próxima da ${minPos}ª colocação (considerando apenas os ${sorted.length} pontos históricos da distribuição).`
          : `Com a pontuação informada, sua posição estimada ficaria entre a ${minPos}ª e a ${maxPos}ª colocação (empate de nota nos dados históricos).`,
      disclaimer,
    };
  }

  const strictlyAbove = sorted.filter((p) => p.scoreValue > userScore);
  const strictlyBelow = sorted.filter((p) => p.scoreValue < userScore);

  if (strictlyAbove.length === 0) {
    const topPos = sorted[0]?.rankPosition ?? 1;
    return {
      available: true,
      sampleSize: sorted.length,
      estimatedRankMin: 1,
      estimatedRankMax: topPos,
      highestDistributionScore: highest,
      lowestDistributionScore: lowest,
      message: `A pontuação informada supera todas as notas registradas na amostra histórica analisada (entre 1ª e ${topPos}ª colocação).`,
      disclaimer,
    };
  }

  if (strictlyBelow.length === 0) {
    const lastPos = sorted[sorted.length - 1]?.rankPosition ?? sorted.length;
    return {
      available: true,
      sampleSize: sorted.length,
      estimatedRankMin: lastPos + 1,
      estimatedRankMax: null,
      highestDistributionScore: highest,
      lowestDistributionScore: lowest,
      message: `A pontuação informada ficou abaixo da menor nota presente na distribuição histórica registrada (além da ${lastPos}ª colocação).`,
      disclaimer,
    };
  }

  const nearestHigher = strictlyAbove[strictlyAbove.length - 1]!;
  const nearestLower = strictlyBelow[0]!;
  const minPos = Math.min(nearestHigher.rankPosition + 1, nearestLower.rankPosition);
  const maxPos = Math.max(nearestHigher.rankPosition + 1, nearestLower.rankPosition);

  return {
    available: true,
    sampleSize: sorted.length,
    estimatedRankMin: minPos,
    estimatedRankMax: maxPos,
    highestDistributionScore: highest,
    lowestDistributionScore: lowest,
    message: `Com a pontuação informada, sua posição estimada ficaria entre a ${minPos}ª e a ${maxPos}ª colocação na distribuição histórica analisada.`,
    disclaimer,
  };
}

export interface SummonsEventForScenario {
  id: string;
  eventType: SummonsEventType;
  eventDate: string | null;
  label: string;
  reachedRankPosition: number | null;
  reachedScore: number | null;
  summonedCount: number | null;
  additionalVacanciesCount: number | null;
  alternationNote: string | null;
  verificationStatus: VerificationStatus;
  sourceTitle: string | null;
  sourceUrl: string | null;
}

export type SummonsScenarioCode =
  | 'WITHIN_IMMEDIATE_VACANCIES'
  | 'WITHIN_HISTORICAL_SUMMONS_RANGE'
  | 'BEYOND_LAST_RECORDED_SUMMONS'
  | 'INSUFFICIENT_HISTORY';

export interface SummonsScenarioAnalysis {
  scenarioCode: SummonsScenarioCode;
  immediateVacancies: number | null;
  reserveListLimit: number | null;
  lastSummonedPosition: number | null;
  lastAppointedPosition: number | null;
  lastSwornInPosition: number | null;
  totalRecordedSummonedCount: number | null;
  events: SummonsEventForScenario[];
  message: string;
  limitations: string[];
}

/**
 * Avalia cenarios historicos de convocacao (Nivel 3 — §13) separando convocacao, nomeacao e posse.
 * Nunca atribui probabilidades ficticias nem promete convocacoes futuras.
 */
export function analyzeSummonsScenario(params: {
  immediateVacancies: number | null;
  reserveListLimit: number | null;
  estimatedRank: RankEstimationResult;
  events: SummonsEventForScenario[];
}): SummonsScenarioAnalysis {
  const limitations = [
    'Convocações futuras dependem da necessidade administrativa, dotação orçamentária e validade do concurso.',
    'O órgão pode ou não utilizar todo o cadastro de reserva; desistências e eliminações podem movimentar listas.',
    'Regras de alternância e proporcionalidade entre listas de concorrência alteram a ordem efetiva de chamadas.',
    'Convocação, nomeação e posse são etapas distintas e não devem ser tratadas como equivalentes.',
  ];

  const orderedEvents = [...params.events].sort((a, b) => {
    if (!a.eventDate && !b.eventDate) return 0;
    if (!a.eventDate) return 1;
    if (!b.eventDate) return -1;
    return a.eventDate.localeCompare(b.eventDate);
  });

  const summonsRanks = orderedEvents
    .filter((e) => e.eventType === 'SUMMONS' && e.reachedRankPosition !== null)
    .map((e) => e.reachedRankPosition!);
  const appointedRanks = orderedEvents
    .filter((e) => e.eventType === 'APPOINTMENT' && e.reachedRankPosition !== null)
    .map((e) => e.reachedRankPosition!);
  const swornInRanks = orderedEvents
    .filter((e) => e.eventType === 'SWEARING_IN' && e.reachedRankPosition !== null)
    .map((e) => e.reachedRankPosition!);

  const lastSummonedPosition = summonsRanks.length > 0 ? Math.max(...summonsRanks) : null;
  const lastAppointedPosition = appointedRanks.length > 0 ? Math.max(...appointedRanks) : null;
  const lastSwornInPosition = swornInRanks.length > 0 ? Math.max(...swornInRanks) : null;

  const countedSummons = orderedEvents.filter(
    (e) => e.eventType === 'SUMMONS' && e.summonedCount !== null,
  );
  const totalRecordedSummonedCount =
    countedSummons.length > 0
      ? countedSummons.reduce((sum, e) => sum + (e.summonedCount ?? 0), 0)
      : null;

  const refPos = params.estimatedRank.available ? params.estimatedRank.estimatedRankMax : null;

  if (refPos === null || (params.immediateVacancies === null && lastSummonedPosition === null)) {
    return {
      scenarioCode: 'INSUFFICIENT_HISTORY',
      immediateVacancies: params.immediateVacancies,
      reserveListLimit: params.reserveListLimit,
      lastSummonedPosition,
      lastAppointedPosition,
      lastSwornInPosition,
      totalRecordedSummonedCount,
      events: orderedEvents,
      message:
        'Não há histórico suficiente (distribuição de posição e registros de vagas/convocações) para avaliar o comportamento histórico da lista.',
      limitations,
    };
  }

  if (params.immediateVacancies !== null && refPos <= params.immediateVacancies) {
    return {
      scenarioCode: 'WITHIN_IMMEDIATE_VACANCIES',
      immediateVacancies: params.immediateVacancies,
      reserveListLimit: params.reserveListLimit,
      lastSummonedPosition,
      lastAppointedPosition,
      lastSwornInPosition,
      totalRecordedSummonedCount,
      events: orderedEvents,
      message: `Nos dados históricos analisados, a faixa estimada (até ${refPos}ª) estaria dentro das ${params.immediateVacancies} vagas imediatas previstas no edital de referência.`,
      limitations,
    };
  }

  if (lastSummonedPosition !== null && refPos <= lastSummonedPosition) {
    return {
      scenarioCode: 'WITHIN_HISTORICAL_SUMMONS_RANGE',
      immediateVacancies: params.immediateVacancies,
      reserveListLimit: params.reserveListLimit,
      lastSummonedPosition,
      lastAppointedPosition,
      lastSwornInPosition,
      totalRecordedSummonedCount,
      events: orderedEvents,
      message: `Nos registros históricos disponíveis, a faixa estimada (até ${refPos}ª) estaria fora das vagas imediatas, mas dentro da faixa historicamente alcançada em convocações posteriores (até ${lastSummonedPosition}ª posição).`,
      limitations,
    };
  }

  return {
    scenarioCode: 'BEYOND_LAST_RECORDED_SUMMONS',
    immediateVacancies: params.immediateVacancies,
    reserveListLimit: params.reserveListLimit,
    lastSummonedPosition,
    lastAppointedPosition,
    lastSwornInPosition,
    totalRecordedSummonedCount,
    events: orderedEvents,
    message: `Nos registros disponíveis, a faixa estimada (${refPos}ª) estaria além da última posição historicamente convocada (${lastSummonedPosition ?? params.immediateVacancies ?? 'N/D'}ª).`,
    limitations,
  };
}
