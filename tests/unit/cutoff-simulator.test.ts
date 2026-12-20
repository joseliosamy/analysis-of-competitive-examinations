import { describe, expect, it } from 'vitest';
import {
  HISTORICAL_CONTEST_SCHEMA_VERSION,
  validateHistoricalContestJson,
} from '@/modules/cutoff-simulator/contract';
import {
  analyzeSummonsScenario,
  compareUserScoreWithObservation,
  estimateRankRangeFromDistribution,
  type ObservationForSimulation,
} from '@/modules/cutoff-simulator/simulation-rules';

function makeObs(overrides: Partial<ObservationForSimulation> = {}): ObservationForSimulation {
  return {
    id: 'obs-1',
    contestId: 'contest-1',
    contestName: 'INSS 2022',
    institution: 'Instituto Nacional do Seguro Social',
    board: 'Cebraspe',
    examYear: 2022,
    roleId: 'role-1',
    roleName: 'Técnico do Seguro Social',
    specialty: null,
    localityId: 'loc-1',
    localityName: 'GEX São Paulo',
    scopeLevel: 'ASSIGNMENT_LOCALITY',
    applicationCitiesNote: 'São Paulo/SP',
    modalityId: 'mod-1',
    modalityCode: 'AC',
    modalityName: 'Ampla Concorrência',
    observationType: 'IMMEDIATE_VACANCIES_CUTOFF',
    stageName: 'Resultado Final',
    scoreScope: 'OBJECTIVE',
    scoreValue: 83,
    maxScore: 120,
    rankPosition: 10,
    applicableVacancies: 10,
    publishedAt: '2023-05-04',
    eventDate: null,
    verificationStatus: 'OFFICIAL_VERIFIED',
    dataAvailabilityStatus: 'VERIFIED_AVAILABLE',
    sourceTitle: 'Resultado Definitivo Cebraspe',
    sourceUrl: 'https://www.cebraspe.org.br/concursos/inss_22',
    sourceCategory: 'OFFICIAL_DEFINITIVE',
    ...overrides,
  };
}

describe('Marco 9.1 — Contrato JSON, Anti-PII e Regras Puras do Simulador de Nota de Corte', () => {
  it('bloqueia campos com dados pessoais identificaveis (LGPD)', () => {
    const withPii = JSON.stringify({
      historical_contest_data_schema_version: HISTORICAL_CONTEST_SCHEMA_VERSION,
      contest: { name: 'Concurso X', institution: 'Órgão X', exam_year: 2024 },
      sources: [],
      roles: [{ key: 'r1', name: 'Analista' }],
      localities: [{ key: 'l1', name: 'Nacional' }],
      modalities: [{ key: 'm1', code: 'AC', name: 'Ampla Concorrência' }],
      score_distributions: [
        {
          role_key: 'r1',
          locality_key: 'l1',
          modality_key: 'm1',
          rank_position: 1,
          score_value: 95,
          candidate_name: 'João Silva',
        },
      ],
    });

    const result = validateHistoricalContestJson(withPii);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'PII_FIELD_FORBIDDEN')).toBe(true);
  });

  it('bloqueia fonte secundaria marcada como OFFICIAL_VERIFIED', () => {
    const withSecondaryOfficial = JSON.stringify({
      historical_contest_data_schema_version: HISTORICAL_CONTEST_SCHEMA_VERSION,
      contest: { name: 'Concurso X', institution: 'Órgão X', exam_year: 2024 },
      sources: [
        {
          key: 's1',
          source_category: 'SECONDARY',
          title: 'Blog de notícias',
          url: 'https://example.com/post',
        },
      ],
      roles: [{ key: 'r1', name: 'Analista' }],
      localities: [{ key: 'l1', name: 'Nacional' }],
      modalities: [{ key: 'm1', code: 'AC', name: 'Ampla Concorrência' }],
      cutoff_observations: [
        {
          role_key: 'r1',
          locality_key: 'l1',
          modality_key: 'm1',
          observation_type: 'IMMEDIATE_VACANCIES_CUTOFF',
          score_value: 80,
          max_score: 100,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
      ],
    });

    const result = validateHistoricalContestJson(withSecondaryOfficial);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'SECONDARY_SOURCE_MARKED_OFFICIAL')).toBe(true);
  });

  it('valida chaves referenciais internas e bloqueia nota maior que pontuacao maxima', () => {
    const badRefs = JSON.stringify({
      historical_contest_data_schema_version: HISTORICAL_CONTEST_SCHEMA_VERSION,
      contest: { name: 'Concurso Y', institution: 'Órgão Y', exam_year: 2025 },
      roles: [{ key: 'r1', name: 'Técnico' }],
      localities: [{ key: 'l1', name: 'DF' }],
      modalities: [{ key: 'm1', code: 'AC', name: 'Ampla Concorrência' }],
      cutoff_observations: [
        {
          role_key: 'r-inexistente',
          locality_key: 'l1',
          modality_key: 'm1',
          observation_type: 'IMMEDIATE_VACANCIES_CUTOFF',
          score_value: 150,
          max_score: 120,
        },
      ],
    });

    const result = validateHistoricalContestJson(badRefs);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'UNKNOWN_ROLE_KEY')).toBe(true);
    expect(result.issues.some((i) => i.code === 'SCORE_EXCEEDS_MAX')).toBe(true);
  });

  it('diferencia correspondencia exata, parcial e dados insuficientes (escala/escopo incompativel)', () => {
    const exact = compareUserScoreWithObservation({
      userScore: 79,
      userMaxScore: 120,
      userScoreScope: 'OBJECTIVE',
      requestedContestId: 'contest-1',
      requestedRoleId: 'role-1',
      requestedLocalityId: 'loc-1',
      requestedModalityId: 'mod-1',
      obs: makeObs(),
    });
    expect(exact.matchLevel).toBe('EXACT');
    expect(exact.pointDifference).toBe(-4);
    expect(exact.relation).toBe('BELOW');
    expect(exact.objectiveInterpretation).toContain('não indica necessariamente eliminação');

    const minPassing = compareUserScoreWithObservation({
      userScore: 72,
      userMaxScore: 120,
      userScoreScope: 'OBJECTIVE',
      requestedContestId: 'contest-1',
      requestedRoleId: 'role-1',
      requestedLocalityId: 'loc-1',
      requestedModalityId: 'mod-1',
      obs: makeObs({ observationType: 'MINIMUM_PASSING_SCORE', scoreValue: 60 }),
    });
    expect(minPassing.relation).toBe('ABOVE');
    expect(minPassing.objectiveInterpretation).toContain(
      'não significa classificação dentro das vagas',
    );

    const incompatibleScale = compareUserScoreWithObservation({
      userScore: 79,
      userMaxScore: 100,
      userScoreScope: 'OBJECTIVE',
      requestedContestId: 'contest-1',
      requestedRoleId: 'role-1',
      requestedLocalityId: 'loc-1',
      requestedModalityId: 'mod-1',
      obs: makeObs({ maxScore: 120 }),
    });
    expect(incompatibleScale.matchLevel).toBe('INSUFFICIENT_DATA');
    expect(incompatibleScale.pointDifference).toBeNull();
  });

  it('recusa estimativa de classificacao sem distribuicao real e estima faixa quando ha dados anonimizados', () => {
    const noDist = estimateRankRangeFromDistribution(85, [{ rankPosition: 10, scoreValue: 83 }]);
    expect(noDist.available).toBe(false);
    expect(noDist.estimatedRankMin).toBeNull();

    const withDist = estimateRankRangeFromDistribution(84, [
      { rankPosition: 1, scoreValue: 96 },
      { rankPosition: 10, scoreValue: 88 },
      { rankPosition: 20, scoreValue: 80 },
      { rankPosition: 30, scoreValue: 74 },
    ]);
    expect(withDist.available).toBe(true);
    expect(withDist.estimatedRankMin).toBe(11);
    expect(withDist.estimatedRankMax).toBe(20);
  });

  it('analisa cenarios historicos de convocacao separando convocacao, nomeacao e posse', () => {
    const rank = estimateRankRangeFromDistribution(81, [
      { rankPosition: 1, scoreValue: 95 },
      { rankPosition: 10, scoreValue: 85 },
      { rankPosition: 18, scoreValue: 80 },
      { rankPosition: 30, scoreValue: 72 },
    ]);
    const scenario = analyzeSummonsScenario({
      immediateVacancies: 10,
      reserveListLimit: 30,
      estimatedRank: rank,
      events: [
        {
          id: 'e1',
          eventType: 'SUMMONS',
          eventDate: '2023-06-01',
          label: '1ª Convocação',
          reachedRankPosition: 15,
          reachedScore: 82,
          summonedCount: 5,
          additionalVacanciesCount: null,
          alternationNote: null,
          verificationStatus: 'OFFICIAL_VERIFIED',
          sourceTitle: 'DOU',
          sourceUrl: 'https://www.in.gov.br',
        },
        {
          id: 'e2',
          eventType: 'SUMMONS',
          eventDate: '2023-10-01',
          label: '2ª Convocação',
          reachedRankPosition: 23,
          reachedScore: 78,
          summonedCount: 8,
          additionalVacanciesCount: null,
          alternationNote: 'Alternância AC/PCD/Negros conforme edital',
          verificationStatus: 'OFFICIAL_VERIFIED',
          sourceTitle: 'DOU',
          sourceUrl: 'https://www.in.gov.br',
        },
        {
          id: 'e3',
          eventType: 'APPOINTMENT',
          eventDate: '2023-11-01',
          label: 'Nomeação',
          reachedRankPosition: 20,
          reachedScore: null,
          summonedCount: 10,
          additionalVacanciesCount: null,
          alternationNote: null,
          verificationStatus: 'OFFICIAL_VERIFIED',
          sourceTitle: 'DOU',
          sourceUrl: 'https://www.in.gov.br',
        },
        {
          id: 'e4',
          eventType: 'SWEARING_IN',
          eventDate: '2023-12-01',
          label: 'Posse',
          reachedRankPosition: 18,
          reachedScore: null,
          summonedCount: 9,
          additionalVacanciesCount: null,
          alternationNote: null,
          verificationStatus: 'OFFICIAL_VERIFIED',
          sourceTitle: 'DOU',
          sourceUrl: 'https://www.in.gov.br',
        },
      ],
    });

    expect(scenario.scenarioCode).toBe('WITHIN_HISTORICAL_SUMMONS_RANGE');
    expect(scenario.lastSummonedPosition).toBe(23);
    expect(scenario.lastAppointedPosition).toBe(20);
    expect(scenario.lastSwornInPosition).toBe(18);
    expect(scenario.totalRecordedSummonedCount).toBe(13);
  });
});
