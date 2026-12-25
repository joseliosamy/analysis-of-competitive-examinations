import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isPerfDebugEnabled, measureServerOp } from '@/lib/perf/measure';
import { AnalyticsService } from '@/modules/analytics/service';
import { AssessmentError } from '@/modules/assessment/errors';
import { AssessmentService } from '@/modules/assessment/service';
import { CutoffSimulatorService } from '@/modules/cutoff-simulator/service';
import { HistoryService } from '@/modules/history/service';
import { ProcessingJobService } from '@/modules/processing/service';
import { computeSharedQuestionKey } from '@/modules/question-bank/fingerprint';
import { QuestionBankService } from '@/modules/question-bank/service';
import { AdminTaxonomySuggestionsService } from '@/modules/taxonomy/admin-suggestions.service';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { UsageTelemetryService } from '@/modules/usage/service';
import { createIsolatedTestDatabase, type AppDatabase } from '@/server/db';
import {
  contestCutoffObservations,
  contestLocalities,
  contestModalities,
  contestRoles,
  contestScoreDistributions,
  contestSources,
  contestSummonsEvents,
  examEvaluations,
  examQuestions,
  exams,
  historicalContests,
  integrationUsageEvents,
  processingJobs,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbQuestionOccurrences,
  qbQuestions,
  questionClassifications,
  subjects,
  taxonomySuggestions,
  topicNodes,
  users,
} from '@/server/db/schema';
import { seedCanonicalTaxonomy } from '@/server/db/seeds/canonical-taxonomy';

function countDbQueries(db: AppDatabase) {
  let selectCount = 0;
  let selectDistinctCount = 0;
  let executeCount = 0;
  const origSelect = db.select.bind(db);
  const origSelectDistinct = db.selectDistinct.bind(db);
  const origExecute = db.execute.bind(db);

  const wrappedSelect = ((...args: Parameters<typeof db.select>) => {
    selectCount += 1;
    return origSelect(...args);
  }) as typeof db.select;
  const wrappedSelectDistinct = ((...args: Parameters<typeof db.selectDistinct>) => {
    selectDistinctCount += 1;
    return origSelectDistinct(...args);
  }) as typeof db.selectDistinct;
  const wrappedExecute = ((...args: Parameters<typeof db.execute>) => {
    executeCount += 1;
    return origExecute(...args);
  }) as typeof db.execute;

  db.select = wrappedSelect;
  db.selectDistinct = wrappedSelectDistinct;
  db.execute = wrappedExecute;

  return {
    getTotal: () => selectCount + selectDistinctCount + executeCount,
    reset: () => {
      selectCount = 0;
      selectDistinctCount = 0;
      executeCount = 0;
    },
    restore: () => {
      db.select = origSelect;
      db.selectDistinct = origSelectDistinct;
      db.execute = origExecute;
    },
  };
}

describe('Operação Performance — Fase 1 (Equivalência, Isolamento Multi-Tenant e Queries)', () => {
  let db: AppDatabase;
  let closeDb: () => Promise<void>;

  let userAId = '';
  let userBId = '';
  let examA1Id = '';
  let examA2Id = '';
  let examB1Id = '';
  let subjectAId = '';
  let qA1FirstKey = '';
  let jobAId = '';
  let contestAId = '';
  let roleAId = '';
  let localityAId = '';
  let modalityAId = '';

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.db as unknown as AppDatabase;
    closeDb = isolated.close;

    await seedCanonicalTaxonomy(db);

    const [userA, userB] = await db
      .insert(users)
      .values([
        { name: 'User A', email: 'perf-a@example.com', emailVerified: true, role: 'ADMIN' },
        { name: 'User B', email: 'perf-b@example.com', emailVerified: true, role: 'USER' },
      ])
      .returning();
    userAId = userA!.id;
    userBId = userB!.id;

    // Taxonomia privada separada por tenant
    const [subjA, subjB] = await db
      .insert(subjects)
      .values([
        {
          userId: userAId,
          name: 'Direito Administrativo',
          normalizedName: 'direito administrativo',
          sortOrder: 0,
        },
        {
          userId: userBId,
          name: 'Segredo Tenant B',
          normalizedName: 'segredo tenant b',
          sortOrder: 0,
        },
      ])
      .returning();
    subjectAId = subjA!.id;

    const [nodeA] = await db
      .insert(topicNodes)
      .values([
        {
          userId: userAId,
          subjectId: subjA!.id,
          name: 'Atos Administrativos',
          normalizedName: 'atos administrativos',
          sortOrder: 0,
        },
        {
          userId: userBId,
          subjectId: subjB!.id,
          name: 'Topico Privado B',
          normalizedName: 'topico privado b',
          sortOrder: 0,
        },
      ])
      .returning();

    // Provas de User A e User B
    const [examA1, examA2, examB1] = await db
      .insert(exams)
      .values([
        {
          userId: userAId,
          name: 'INSS Simulado 1',
          contestName: 'INSS 2026',
          board: 'CEBRASPE',
          institution: 'INSS',
          examYear: 2026,
          takenAt: '2026-01-10',
          originType: 'OWN_SIMULATED',
          evaluationMode: 'TRUE_FALSE',
          pointsPerCorrect: '1.0000',
          pointsPerWrong: '-1.0000',
          pointsPerBlank: '0.0000',
          voidPolicy: 'AWARD_ALL',
          allowNegativeScore: true,
          status: 'ANALYZED',
        },
        {
          userId: userAId,
          name: 'INSS Simulado 2',
          contestName: 'INSS 2026',
          board: 'CEBRASPE',
          institution: 'INSS',
          examYear: 2026,
          takenAt: '2026-02-15',
          originType: 'OWN_SIMULATED',
          evaluationMode: 'TRUE_FALSE',
          pointsPerCorrect: '1.0000',
          pointsPerWrong: '-1.0000',
          pointsPerBlank: '0.0000',
          voidPolicy: 'AWARD_ALL',
          allowNegativeScore: true,
          status: 'CORRECTED',
        },
        {
          userId: userBId,
          name: 'Prova Privada B',
          contestName: 'PRIVADO 2026',
          board: 'FGV',
          institution: 'ORGAO B',
          examYear: 2026,
          takenAt: '2026-02-20',
          originType: 'OFFICIAL_CONTEST',
          evaluationMode: 'TRUE_FALSE',
          pointsPerCorrect: '1.0000',
          pointsPerWrong: '0.0000',
          pointsPerBlank: '0.0000',
          voidPolicy: 'EXCLUDE_FROM_TOTAL',
          allowNegativeScore: false,
          status: 'ANALYZED',
        },
      ])
      .returning();
    examA1Id = examA1!.id;
    examA2Id = examA2!.id;
    examB1Id = examB1!.id;

    // Questoes com enunciados longos para validar projecoes leves
    const longPadding = 'Texto base longo de apoio '.repeat(30);
    const qA1Inserted = await db
      .insert(examQuestions)
      .values([
        {
          userId: userAId,
          examId: examA1Id,
          questionNumber: 1,
          questionType: 'TRUE_FALSE',
          statement: `Questao A1-1 sobre atos administrativos. ${longPadding}`,
          answerState: 'ANSWERED',
          selectedAnswer: 'TRUE',
          officialAnswer: 'TRUE',
          isVoid: false,
          weight: '1.0000',
        },
        {
          userId: userAId,
          examId: examA1Id,
          questionNumber: 2,
          questionType: 'TRUE_FALSE',
          statement: `Questao A1-2 sobre anulacao e revogacao. ${longPadding}`,
          answerState: 'ANSWERED',
          selectedAnswer: 'FALSE',
          officialAnswer: 'TRUE',
          isVoid: false,
          weight: '1.0000',
        },
        {
          userId: userAId,
          examId: examA2Id,
          questionNumber: 1,
          questionType: 'TRUE_FALSE',
          statement: `Questao A2-1 sobre poder de policia. ${longPadding}`,
          answerState: 'ANSWERED',
          selectedAnswer: 'TRUE',
          officialAnswer: 'TRUE',
          isVoid: false,
          weight: '1.0000',
        },
        {
          userId: userAId,
          examId: examA2Id,
          questionNumber: 2,
          questionType: 'TRUE_FALSE',
          statement: `Questao A2-2 sobre licitacoes. ${longPadding}`,
          answerState: 'BLANK',
          selectedAnswer: null,
          officialAnswer: 'FALSE',
          isVoid: false,
          weight: '1.0000',
        },
        {
          userId: userBId,
          examId: examB1Id,
          questionNumber: 1,
          questionType: 'TRUE_FALSE',
          statement: `Questao exclusiva do tenant B com conteudo longo. ${longPadding}`,
          answerState: 'ANSWERED',
          selectedAnswer: 'TRUE',
          officialAnswer: 'TRUE',
          isVoid: false,
          weight: '1.0000',
        },
      ])
      .returning();

    await db.insert(questionClassifications).values([
      {
        userId: userAId,
        examQuestionId: qA1Inserted[0]!.id,
        subjectId: subjectAId,
        topicNodeId: nodeA!.id,
        isPrimary: true,
      },
      {
        userId: userAId,
        examQuestionId: qA1Inserted[1]!.id,
        subjectId: subjectAId,
        topicNodeId: nodeA!.id,
        isPrimary: true,
      },
      {
        userId: userAId,
        examQuestionId: qA1Inserted[2]!.id,
        subjectId: subjectAId,
        topicNodeId: nodeA!.id,
        isPrimary: true,
      },
      {
        userId: userBId,
        examQuestionId: qA1Inserted[4]!.id,
        subjectId: subjB!.id,
        topicNodeId: null,
        isPrimary: true,
      },
    ]);

    await db.insert(examEvaluations).values([
      {
        userId: userAId,
        examId: examA1Id,
        engineVersion: '1.0.0',
        examVersion: 1,
        triggerReason: 'MANUAL_EVALUATION',
        officialAnswersHash: 'hash-a1',
        scoringSnapshotJson: { pointsPerCorrect: 1 },
        summaryJson: { netScore: 0 },
        detailsSnapshotJson: { huge: 'payload'.repeat(500) },
      },
    ]);

    // Banco de Questoes (qb_*)
    const [qbQ1] = await db
      .insert(qbQuestions)
      .values([
        {
          userId: userAId,
          questionType: 'TRUE_FALSE',
          statement: qA1Inserted[0]!.statement!,
          board: 'CEBRASPE',
          institution: 'INSS',
          contestName: 'INSS 2026',
          examYear: 2026,
          contentHash: 'qb-hash-a1-1',
        },
        {
          userId: userBId,
          questionType: 'TRUE_FALSE',
          statement: qA1Inserted[4]!.statement!,
          board: 'FGV',
          institution: 'ORGAO B',
          contestName: 'PRIVADO 2026',
          examYear: 2026,
          contentHash: 'qb-hash-b1-1',
        },
      ])
      .returning();

    const [akvA] = await db
      .insert(qbAnswerKeyVersions)
      .values({
        userId: userAId,
        examId: examA1Id,
        versionType: 'DEFINITIVE',
        label: 'Definitivo A',
        isCurrent: true,
      })
      .returning();

    await db.insert(qbQuestionOccurrences).values({
      userId: userAId,
      questionId: qbQ1!.id,
      examId: examA1Id,
      legacyExamQuestionId: qA1Inserted[0]!.id,
      questionNumber: 1,
    });

    await db.insert(qbAnswerKeyItems).values({
      answerKeyVersionId: akvA!.id,
      questionId: qbQ1!.id,
      acceptedAnswerJson: { value: 'TRUE' },
      isVoid: false,
    });

    qA1FirstKey = computeSharedQuestionKey({
      questionType: 'TRUE_FALSE',
      statement: qbQ1!.statement,
      board: qbQ1!.board,
      examYear: qbQ1!.examYear,
      officialAnswer: 'TRUE',
      isVoid: false,
    });

    // Concurso historico para CutoffSimulatorService
    const [contestA] = await db
      .insert(historicalContests)
      .values({
        userId: userAId,
        name: 'INSS 2022',
        institution: 'INSS',
        board: 'CEBRASPE',
        examYear: 2022,
        status: 'HOMOLOGATED',
      })
      .returning();
    contestAId = contestA!.id;

    const [roleA] = await db
      .insert(contestRoles)
      .values({ userId: userAId, contestId: contestAId, name: 'Tecnico' })
      .returning();
    roleAId = roleA!.id;

    const [locA] = await db
      .insert(contestLocalities)
      .values({ userId: userAId, contestId: contestAId, name: 'GEX Sao Paulo' })
      .returning();
    localityAId = locA!.id;

    const [modA] = await db
      .insert(contestModalities)
      .values({
        userId: userAId,
        contestId: contestAId,
        code: 'AC',
        name: 'Ampla Concorrencia',
        isDefaultWideCompetition: true,
      })
      .returning();
    modalityAId = modA!.id;

    const [srcA] = await db
      .insert(contestSources)
      .values({
        userId: userAId,
        contestId: contestAId,
        sourceCategory: 'OFFICIAL_DEFINITIVE',
        title: 'Edital Oficial',
      })
      .returning();

    await db.insert(contestCutoffObservations).values([
      {
        userId: userAId,
        contestId: contestAId,
        roleId: roleAId,
        localityId: localityAId,
        modalityId: modalityAId,
        observationType: 'IMMEDIATE_VACANCIES_CUTOFF',
        scoreValue: '85.0000',
        maxScore: '120.0000',
        isCurrent: true,
        sourceId: srcA!.id,
      },
      {
        userId: userAId,
        contestId: contestAId,
        roleId: roleAId,
        localityId: localityAId,
        modalityId: modalityAId,
        observationType: 'IMMEDIATE_VACANCIES_CUTOFF',
        scoreValue: '82.0000',
        maxScore: '120.0000',
        isCurrent: false,
        sourceId: srcA!.id,
      },
    ]);
    await db.insert(contestSummonsEvents).values({
      userId: userAId,
      contestId: contestAId,
      localityId: localityAId,
      modalityId: modalityAId,
      eventType: 'SUMMONS',
      label: '1a Convocacao',
    });
    await db.insert(contestScoreDistributions).values({
      userId: userAId,
      contestId: contestAId,
      roleId: roleAId,
      localityId: localityAId,
      modalityId: modalityAId,
      rankPosition: 1,
      scoreValue: '100.0000',
    });

    // Processing job com draft grande e sugestao de taxonomia
    const sampleText = 'Enunciado de teste para sugestao canonica. '.repeat(12);
    const [jobA] = await db
      .insert(processingJobs)
      .values({
        userId: userAId,
        status: 'READY_FOR_REVIEW',
        answerInputMode: 'TEXT',
        draftPayloadJson: {
          schema_version: '2.0',
          questions: [
            { n: 7, s: sampleText, t: 'TRUE_FALSE', u: { status: 'BLANK' }, g: { status: 'VALID', value: 'TRUE' }, c: [] },
          ],
        },
        omrCropsJson: [{ questionNumber: 7, reason: 'UNREADABLE', imageDataUrl: 'data:image/png;base64,AAA' }],
      })
      .returning();
    jobAId = jobA!.id;

    await db.insert(taxonomySuggestions).values({
      jobId: jobAId,
      questionNumber: 7,
      suggestedSubject: 'Direito Previdenciario',
      suggestedPathJson: ['Beneficios', 'Auxilio'],
      confidence: 'HIGH',
      status: 'PENDING',
    });

    await db.insert(integrationUsageEvents).values([
      {
        provider: 'GEMINI',
        operation: 'CLASSIFY_BATCH',
        status: 'SUCCESS',
        requestsCount: 3,
        inputTokens: 1200,
        outputTokens: 400,
        durationMs: 350,
      },
      {
        provider: 'R2',
        operation: 'PUT_OBJECT',
        status: 'SUCCESS',
        requestsCount: 2,
        bytesDelta: 1024 * 1024,
      },
    ]);
  });

  afterAll(async () => {
    await closeDb();
  });

  it('measureServerOp respeita flag PERF_DEBUG e nao adiciona overhead quando desativado', async () => {
    const prevDebug = process.env.PERF_DEBUG;
    const prevNodeEnv = process.env.NODE_ENV;
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      process.env.PERF_DEBUG = '0';
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      expect(isPerfDebugEnabled()).toBe(false);
      expect(await measureServerOp('op:off', async () => 42)).toBe(42);
      expect(warnSpy).not.toHaveBeenCalled();

      process.env.PERF_DEBUG = '1';
      expect(isPerfDebugEnabled()).toBe(true);
      expect(await measureServerOp('op:on', async () => 'ok')).toBe('ok');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/^\[perf\] op:on \d+\.\d+ms$/));
    } finally {
      process.env.PERF_DEBUG = prevDebug;
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      warnSpy.mockRestore();
    }
  });

  it('HistoryService.getProvasListAndEvolution equivale exatamente aos metodos separados e isola tenants', async () => {
    const assessmentSvc = new AssessmentService(db);
    const historySvc = new HistoryService(db);
    const counter = countDbQueries(db);

    const [expectedExams, expectedOverview] = await Promise.all([
      assessmentSvc.listUserExamsWithSummary(userAId),
      historySvc.getHistoryOverview(userAId, {}),
    ]);
    const oldQueries = counter.getTotal();

    counter.reset();
    const combinedStart = performance.now();
    const unified = await historySvc.getProvasListAndEvolution(userAId);
    const newQueries = counter.getTotal();
    const combinedMs = performance.now() - combinedStart;
    counter.restore();

    expect(unified.exams).toEqual(expectedExams);
    expect(unified.evolution).toEqual(expectedOverview.evolution);
    expect(unified.exams.some((e) => e.id === examB1Id)).toBe(false);
    expect(newQueries).toBe(5);
    expect(newQueries).toBeLessThan(oldQueries);
    expect(combinedMs).toBeGreaterThanOrEqual(0);
  });

  it('AssessmentService.getExamSummaryOnly equivale ao detail.summary e bloqueia outro tenant (404)', async () => {
    const svc = new AssessmentService(db);
    const [detail, summaryOnly] = await Promise.all([
      svc.getExamAssessmentDetail(userAId, examA1Id),
      svc.getExamSummaryOnly(userAId, examA1Id),
    ]);

    expect(summaryOnly.summary).toEqual(detail.summary);
    expect(summaryOnly.exam.id).toBe(detail.exam.id);
    expect(detail.lastSnapshot?.id).toBeTruthy();

    await expect(svc.getExamSummaryOnly(userBId, examA1Id)).rejects.toMatchObject({
      statusCode: 404,
    } satisfies Partial<AssessmentError>);
  });

  it('TaxonomyService.getTaxonomyTree com includeCounts: false omite GROUP BY mantendo a arvore intacta', async () => {
    const svc = new TaxonomyService(db);
    const counter = countDbQueries(db);

    const fullTree = await svc.getTaxonomyTree(userAId, { includeInactive: true, includeCounts: true });
    const fullQueries = counter.getTotal();

    counter.reset();
    const lightTree = await svc.getTaxonomyTree(userAId, {
      includeInactive: true,
      includeCounts: false,
    });
    const lightQueries = counter.getTotal();
    counter.restore();

    expect(fullQueries).toBe(3);
    expect(lightQueries).toBe(2);
    expect(lightTree.map((s) => s.id)).toEqual(fullTree.map((s) => s.id));
    expect(lightTree[0]?.totalQuestionCount).toBe(0);
    expect(lightTree.some((s) => s.name === 'Segredo Tenant B')).toBe(false);
  });

  it('QuestionBankService usa taxonomia escopada e fast-path indexado na 2a resposta mantendo isolamento', async () => {
    const svc = new QuestionBankService(db);
    const listed = await svc.listQuestions(userAId, { page: 1, pageSize: 20 });

    expect(listed.items.length).toBe(1);
    expect(listed.items[0]?.subjectName).toBe('Direito Administrativo');
    expect(listed.items[0]?.topicPath).toEqual(['Atos Administrativos']);

    // 1a resposta (fallback popula user_question_responses com sourceQuestionId)
    const first = await svc.submitAnswer(userAId, {
      questionKey: qA1FirstKey,
      answerState: 'ANSWERED',
      selectedAnswer: 'TRUE',
    });
    expect(first.outcome).toBe('CORRECT');

    // 2a resposta (userB usa fast-path indexado sem varrer qb_questions inteiro)
    const counter = countDbQueries(db);
    const second = await svc.submitAnswer(userBId, {
      questionKey: qA1FirstKey,
      answerState: 'ANSWERED',
      selectedAnswer: 'FALSE',
    });
    const submitQueries = counter.getTotal();
    counter.restore();

    expect(second.outcome).toBe('INCORRECT');
    expect(second.userPractice.attemptsCount).toBe(1); // Isolado de userA
    expect(submitQueries).toBeLessThanOrEqual(5);
  });

  it('CutoffSimulatorService.listContestsCatalog agrega contagens via SQL e runSimulation usa resumo leve', async () => {
    const svc = new CutoffSimulatorService(db);
    const catalog = await svc.listContestsCatalog(userAId);
    expect(catalog).toHaveLength(1);
    expect(catalog[0]?.counts).toEqual({
      observations: 1,
      supersededObservations: 1,
      summonsEvents: 1,
      distributionPoints: 1,
      sources: 1,
    });

    const otherTenantCatalog = await svc.listContestsCatalog(userBId);
    expect(otherTenantCatalog).toEqual([]);

    const sim = await svc.runSimulation(userAId, {
      sourceExamId: examA1Id,
      contestId: contestAId,
      roleId: roleAId,
      localityId: localityAId,
      modalityId: modalityAId,
    });
    expect(sim.inputSummary.scoreValue).toBe(0);
    expect(sim.comparisons.length).toBeGreaterThan(0);
  });

  it('AdminTaxonomySuggestionsService.list extrai sampleStatement via SQL JSONB sem carregar draft inteiro', async () => {
    const svc = new AdminTaxonomySuggestionsService(db);
    const res = await svc.list({ status: 'PENDING', page: 1, pageSize: 20 });
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.sampleStatement?.length).toBe(260);
    expect(res.items[0]?.sampleStatement).toContain('Enunciado de teste para sugestao canonica.');
  });

  it('UsageTelemetryService.getDashboardSummary e ProcessingJobService.getJobStatusForUser retornam dados consistentes e leves', async () => {
    const usageSvc = new UsageTelemetryService(db);
    const summary = await usageSvc.getDashboardSummary(30);
    expect(summary.gemini.requestsToday).toBe(3);
    expect(summary.gemini.tokensToday).toBe(1600);
    expect(summary.r2.storageUsedMb).toBe(1);

    const procSvc = new ProcessingJobService(db);
    const statusOnly = await procSvc.getJobStatusForUser(userAId, jobAId);
    expect(statusOnly?.id).toBe(jobAId);
    expect(statusOnly?.draftPayloadJson).toBeNull();
    expect(statusOnly?.omrCropsJson).toEqual([]);
    expect(await procSvc.getJobStatusForUser(userBId, jobAId)).toBeNull();
  });

  it('AnalyticsService.getDashboardAnalytics mantem resultados exatos com projecoes leves', async () => {
    const svc = new AnalyticsService(db);
    const dash = await svc.getDashboardAnalytics(userAId, {});
    expect(dash.overview.totalExamsCount).toBe(2);
    expect(dash.overview.totalQuestions).toBe(4);
    expect(dash.overview.correctCount).toBe(2);
    expect(dash.overview.incorrectCount).toBe(1);
    expect(dash.overview.blankCount).toBe(1);
  });
});
