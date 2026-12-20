import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssessmentService } from '@/modules/assessment/service';
import { HISTORICAL_CONTEST_SCHEMA_VERSION } from '@/modules/cutoff-simulator/contract';
import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { IMPORT_SCHEMA_VERSION } from '@/modules/imports/contract';
import { ImportService } from '@/modules/imports/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { users } from '@/server/db/schema';

describe('Marco 9.1 — CutoffSimulatorService: Ingestao Versionada, Superseding, Simulacao e Isolamento Multi-Tenant', () => {
  let dbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let simService: CutoffSimulatorService;
  let importService: ImportService;
  let assessmentService: AssessmentService;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    dbHandle = await createIsolatedTestDatabase();
    simService = new CutoffSimulatorService(dbHandle.db);
    importService = new ImportService(dbHandle.db);
    assessmentService = new AssessmentService(dbHandle.db);

    const [uA] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Sim A', email: 'sim-a@example.com' })
      .returning({ id: users.id });
    const [uB] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Sim B', email: 'sim-b@example.com' })
      .returning({ id: users.id });

    userAId = uA!.id;
    userBId = uB!.id;
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it('valida ingestao ACID, hash duplicado, retificacao supersedida, simulacao por nota/prova, comparacao de localidades e isolamento Usuario A vs B', async () => {
    // 1. Importacao do primeiro concurso historico com 2 localidades, distribuicao anonimizada e eventos separados
    const payloadV1 = {
      historical_contest_data_schema_version: HISTORICAL_CONTEST_SCHEMA_VERSION,
      researched_at: '2026-12-20',
      contest: {
        name: 'Concurso Referência INSS 2022',
        institution: 'Instituto Nacional do Seguro Social',
        institution_acronym: 'INSS',
        administrative_sphere: 'FEDERAL',
        board: 'Cebraspe',
        exam_year: 2022,
        status: 'HOMOLOGATED',
        validity_months: 12,
      },
      sources: [
        {
          key: 's1',
          source_category: 'OFFICIAL_DEFINITIVE',
          title: 'Edital Resultado Definitivo',
          url: 'https://www.cebraspe.org.br/concursos/inss_22',
          publisher: 'Cebraspe',
          published_at: '2023-05-04',
        },
      ],
      roles: [{ key: 'tss', name: 'Técnico do Seguro Social' }],
      localities: [
        {
          key: 'sp',
          scope_level: 'ASSIGNMENT_LOCALITY',
          name: 'GEX São Paulo',
          state_code: 'SP',
          application_cities_note: 'São Paulo/SP e Campinas/SP',
        },
        {
          key: 'rj',
          scope_level: 'ASSIGNMENT_LOCALITY',
          name: 'GEX Rio de Janeiro',
          state_code: 'RJ',
        },
      ],
      modalities: [
        {
          key: 'ac',
          code: 'AC',
          name: 'Ampla Concorrência',
          is_default_wide_competition: true,
        },
      ],
      vacancies: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          immediate_vacancies: 10,
          reserve_list_limit: 20,
          source_key: 's1',
        },
        {
          role_key: 'tss',
          locality_key: 'rj',
          modality_key: 'ac',
          immediate_vacancies: 8,
          reserve_list_limit: 16,
          source_key: 's1',
        },
      ],
      cutoff_observations: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          observation_type: 'MINIMUM_PASSING_SCORE',
          score_scope: 'OBJECTIVE',
          score_value: 36,
          max_score: 120,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          observation_type: 'IMMEDIATE_VACANCIES_CUTOFF',
          score_scope: 'OBJECTIVE',
          score_value: 84,
          max_score: 120,
          rank_position: 10,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
        {
          role_key: 'tss',
          locality_key: 'rj',
          modality_key: 'ac',
          observation_type: 'IMMEDIATE_VACANCIES_CUTOFF',
          score_scope: 'OBJECTIVE',
          score_value: 78,
          max_score: 120,
          rank_position: 8,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
      ],
      summons_events: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          event_type: 'SUMMONS',
          event_date: '2023-07-01',
          label: '1ª Convocação',
          reached_rank_position: 15,
          summoned_count: 5,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          event_type: 'APPOINTMENT',
          event_date: '2023-08-01',
          label: '1ª Nomeação',
          reached_rank_position: 12,
          summoned_count: 12,
          verification_status: 'OFFICIAL_VERIFIED',
          source_key: 's1',
        },
      ],
      score_distributions: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          score_scope: 'OBJECTIVE',
          max_score: 120,
          rank_position: 1,
          score_value: 98,
        },
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          score_scope: 'OBJECTIVE',
          max_score: 120,
          rank_position: 10,
          score_value: 84,
        },
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          score_scope: 'OBJECTIVE',
          max_score: 120,
          rank_position: 18,
          score_value: 76,
        },
      ],
    };

    const prev1 = await simService.previewHistoricalImport(userAId, JSON.stringify(payloadV1));
    expect(prev1.canCommit).toBe(true);
    const commit1 = await simService.commitHistoricalImport(userAId, {
      previewBatchId: prev1.previewBatchId!,
    });
    expect(commit1.insertedObservationsCount).toBe(3);

    // 2. Reenvio do mesmo JSON detecta hash duplicado e bloqueia sem override
    const prevDup = await simService.previewHistoricalImport(userAId, JSON.stringify(payloadV1));
    expect(prevDup.duplicateBatchFound).not.toBeNull();
    await expect(
      simService.commitHistoricalImport(userAId, { previewBatchId: prevDup.previewBatchId! }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // 3. Retificacao posterior supersede a observacao anterior sem apaga-la!
    const payloadRetif = {
      historical_contest_data_schema_version: HISTORICAL_CONTEST_SCHEMA_VERSION,
      contest: {
        name: 'Concurso Referência INSS 2022',
        institution: 'Instituto Nacional do Seguro Social',
        exam_year: 2022,
        status: 'HOMOLOGATED',
      },
      sources: [
        {
          key: 's2',
          source_category: 'OFFICIAL_RECTIFIED',
          title: 'Retificação de Corte SP',
          url: 'https://www.cebraspe.org.br/concursos/inss_22/retif',
        },
      ],
      roles: [{ key: 'tss', name: 'Técnico do Seguro Social' }],
      localities: [{ key: 'sp', scope_level: 'ASSIGNMENT_LOCALITY', name: 'GEX São Paulo' }],
      modalities: [{ key: 'ac', code: 'AC', name: 'Ampla Concorrência' }],
      cutoff_observations: [
        {
          role_key: 'tss',
          locality_key: 'sp',
          modality_key: 'ac',
          observation_type: 'IMMEDIATE_VACANCIES_CUTOFF',
          score_scope: 'OBJECTIVE',
          score_value: 82,
          max_score: 120,
          rank_position: 10,
          verification_status: 'OFFICIAL_RECTIFIED',
          supersedes_previous: true,
          retification_note: 'Alteração após recurso oficial',
          source_key: 's2',
        },
      ],
    };

    const prevRetif = await simService.previewHistoricalImport(
      userAId,
      JSON.stringify(payloadRetif),
    );
    expect(prevRetif.matchingExistingContest?.id).toBe(commit1.contestId);
    const commitRetif = await simService.commitHistoricalImport(userAId, {
      previewBatchId: prevRetif.previewBatchId!,
      targetContestId: commit1.contestId,
    });
    expect(commitRetif.supersededObservationsCount).toBe(1);

    const catalogA = await simService.listContestsCatalog(userAId);
    expect(catalogA).toHaveLength(1);
    expect(catalogA[0]?.counts.supersededObservations).toBe(1);
    expect(catalogA[0]?.counts.observations).toBe(3);

    const c = catalogA[0]!;
    const spLoc = c.localities.find((l) => l.name === 'GEX São Paulo')!;
    const tssRole = c.roles[0]!;
    const acMod = c.modalities[0]!;

    // 4. Simulacao manual usando o corte retificado (82 pts) e estimativa de faixa + cenario de convocacao
    const simRes = await simService.runSimulation(userAId, {
      manualScore: 80,
      manualMaxScore: 120,
      scoreScope: 'OBJECTIVE',
      contestId: c.id,
      roleId: tssRole.id,
      localityId: spLoc.id,
      modalityId: acMod.id,
    });

    expect(simRes.overallMatchLevel).toBe('EXACT');
    expect(simRes.supersededCountInScope).toBe(1);
    const cutComp = simRes.comparisons.find(
      (x) => x.observation.observationType === 'IMMEDIATE_VACANCIES_CUTOFF',
    );
    expect(cutComp?.observation.scoreValue).toBe(82);
    expect(cutComp?.pointDifference).toBe(-2);
    expect(simRes.localityComparison).toHaveLength(2);
    expect(simRes.rankEstimation.available).toBe(true);
    expect(simRes.summonsScenario.lastSummonedPosition).toBe(15);
    expect(simRes.summonsScenario.lastAppointedPosition).toBe(12);

    // 5. Simulacao integrada com prova real do usuario (simulado generico alerta ausencia de vinculo automatico)
    const examPrev = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify({
        schema_version: IMPORT_SCHEMA_VERSION,
        exam: {
          title: 'Simulado Genérico INSS',
          taken_at: '2026-10-01',
          origin_type: 'OWN_SIMULATED',
          evaluation_mode: 'TRUE_FALSE',
          scoring_rule: {
            points_per_correct: 1,
            points_per_wrong: 0,
            points_per_blank: 0,
            void_policy: 'EXCLUDE_FROM_TOTAL',
            allow_negative_score: true,
          },
        },
        questions: [
          {
            question_number: 1,
            question_type: 'TRUE_FALSE',
            statement: 'Q1',
            official_answer: { status: 'DEFINED', value: 'TRUE' },
            user_attempt: { answer_state: 'ANSWERED', selected_answer: 'TRUE' },
          },
        ],
      }),
      inputMethod: 'DIRECT_PASTE',
    });
    const examCommitted = await importService.commitImport(userAId, {
      previewBatchId: examPrev.previewBatchId!,
      categoryResolutions: {},
      allowWarnings: true,
      overrideDuplicateHash: false,
    });
    await assessmentService.concludeExamEvaluation(userAId, examCommitted.examId);

    const simFromExam = await simService.runSimulation(userAId, {
      sourceExamId: examCommitted.examId,
      scoreScope: 'OBJECTIVE',
    });
    expect(simFromExam.autoMatchWarning).toContain('simulado genérico');
    expect(simFromExam.inputSummary.scoreValue).toBe(1);

    // 6. Isolamento Multi-Tenant (Usuario B nao enxerga base historica do Usuario A)
    const catalogB = await simService.listContestsCatalog(userBId);
    expect(catalogB).toHaveLength(0);
    await expect(
      simService.runSimulation(userBId, { sourceExamId: examCommitted.examId }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
