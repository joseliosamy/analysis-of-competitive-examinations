import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnalyticsService } from '@/modules/analytics/service';
import { AssessmentService } from '@/modules/assessment/service';
import { IMPORT_SCHEMA_VERSION } from '@/modules/imports/contract';
import { ImportService } from '@/modules/imports/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { users } from '@/server/db/schema';

describe('Marco 8 — AnalyticsService, Consistencia com Motor, Comparabilidade de Escalas, Filtros e Isolamento Multi-Tenant', () => {
  let dbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let importService: ImportService;
  let assessmentService: AssessmentService;
  let analyticsService: AnalyticsService;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    dbHandle = await createIsolatedTestDatabase();
    importService = new ImportService(dbHandle.db);
    assessmentService = new AssessmentService(dbHandle.db);
    analyticsService = new AnalyticsService(dbHandle.db);

    const [uA] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Dash A', email: 'dash-a@example.com' })
      .returning({ id: users.id });
    const [uB] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Dash B', email: 'dash-b@example.com' })
      .returning({ id: users.id });

    userAId = uA!.id;
    userBId = uB!.id;
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  async function importAndCommit(userId: string, payload: Record<string, unknown>) {
    const prev = await importService.previewImport(userId, {
      rawJsonText: JSON.stringify(payload),
      inputMethod: 'DIRECT_PASTE',
    });
    const resolutions: Record<string, { action: 'CREATE_CATEGORY' }> = {};
    for (const cat of prev.unknownCategories) {
      resolutions[cat.pathKey] = { action: 'CREATE_CATEGORY' };
    }
    return importService.commitImport(userId, {
      previewBatchId: prev.previewBatchId!,
      categoryResolutions: resolutions,
      allowWarnings: true,
      overrideDuplicateHash: false,
    });
  }

  it('consolida multiplas provas heterogeneas com fidelidade ao motor, respeita BR-009, filtra corretamente e isola Usuario A vs B', async () => {
    // 1. Estado vazio inicial
    const emptyDash = await analyticsService.getDashboardAnalytics(userAId);
    expect(emptyDash.hasAnyExams).toBe(false);
    expect(emptyDash.overview.totalQuestions).toBe(0);
    expect(emptyDash.overview.overallAccuracyPct).toBeNull();

    // 2. Importa Prova 1 (Cebraspe +1/-1/0) com 4 questoes (5 niveis de taxonomia + anulada + nao classificada)
    const exam1 = await importAndCommit(userAId, {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'INSS 2025 — Cebraspe',
        contest: 'INSS 2025',
        board: 'Cebraspe',
        taken_at: '2025-11-10',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'TRUE_FALSE',
        scoring_rule: {
          points_per_correct: 1,
          points_per_wrong: -1,
          points_per_blank: 0,
          void_policy: 'EXCLUDE_FROM_TOTAL',
          allow_negative_score: true,
        },
      },
      questions: [
        {
          question_number: 1,
          question_type: 'TRUE_FALSE',
          statement: 'Q1 Prev profunda (correta)',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Benefícios em espécie', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Q2 Prev intermediaria (errada)',
          official_answer: { status: 'DEFINED', value: 'FALSE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios'],
          },
        },
        {
          question_number: 3,
          question_type: 'TRUE_FALSE',
          statement: 'Q3 Anulada',
          official_answer: { status: 'VOID', value: null },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Custeio'],
          },
        },
        {
          question_number: 4,
          question_type: 'TRUE_FALSE',
          statement: 'Q4 Nao classificada (correta)',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: { subject: null, topic_path: [] },
        },
      ],
    });

    const d1 = await assessmentService.getExamAssessmentDetail(userAId, exam1.examId);
    await assessmentService.saveQuestionAnswer(userAId, exam1.examId, d1.questions[0]!.id, {
      answerState: 'ANSWERED',
      selectedAnswer: 'TRUE', // Correta
    });
    await assessmentService.saveQuestionAnswer(userAId, exam1.examId, d1.questions[1]!.id, {
      answerState: 'ANSWERED',
      selectedAnswer: 'TRUE', // Incorreta
    });
    await assessmentService.saveQuestionAnswer(userAId, exam1.examId, d1.questions[3]!.id, {
      answerState: 'ANSWERED',
      selectedAnswer: 'TRUE', // Correta (nao classificada)
    });
    await assessmentService.concludeExamEvaluation(userAId, exam1.examId);

    // 3. Importa Prova 2 (FCC +1/0/0 — escala DIFERENTE!) com 2 questoes em andamento (1 branco, 1 pendente)
    const exam2 = await importAndCommit(userAId, {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'TRT 2025 — FCC',
        contest: 'TRT 2025',
        board: 'FCC',
        taken_at: '2025-11-18',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MULTIPLE_CHOICE',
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
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Q1 Admin (em branco)',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          classification: {
            subject: 'Direito Administrativo',
            topic_path: ['Atos Administrativos'],
          },
        },
        {
          question_number: 2,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Q2 Admin (nao informada -> PENDING)',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'B' },
          classification: {
            subject: 'Direito Administrativo',
            topic_path: ['Atos Administrativos'],
          },
        },
      ],
    });

    const d2 = await assessmentService.getExamAssessmentDetail(userAId, exam2.examId);
    await assessmentService.saveQuestionAnswer(userAId, exam2.examId, d2.questions[0]!.id, {
      answerState: 'BLANK',
      selectedAnswer: null,
    });

    // 4. Visao global (ambas as provas)
    const globalDash = await analyticsService.getDashboardAnalytics(userAId);
    expect(globalDash.hasAnyExams).toBe(true);
    expect(globalDash.overview).toMatchObject({
      totalExamsCount: 2,
      evaluatedExamsCount: 1,
      inProgressExamsCount: 1,
      totalQuestions: 6, // 4 + 2
      validQuestions: 4, // 2C + 1E + 1B (1 anulada + 1 pendente fora de N_v)
      answeredQuestions: 3, // 2C + 1E
      correctCount: 2,
      incorrectCount: 1,
      blankCount: 1,
      voidCount: 1,
      pendingCount: 1,
      overallAccuracyPct: 50, // 2/4
      answeredPrecisionPct: 66.67, // 2/3
      responseRatePct: 75, // 3/4
    });

    // BR-009: regras heterogeneas (+1/-1 vs +1/0) NAO podem ser somadas!
    expect(globalDash.scoreSummary.isComparable).toBe(false);
    expect(globalDash.scoreSummary.netScore).toBeNull();

    // BR-015 e BR-016: roll-up sem dupla contagem e Q4 isolada em unclassified
    const prevSubject = globalDash.taxonomyRollup.subjects.find(
      (s) => s.name === 'Direito Previdenciário',
    )!;
    expect(prevSubject.summary.totalQuestions).toBe(3); // Q1 + Q2 + Q3 (sem Q4!)
    expect(prevSubject.summary.correctCount).toBe(1);
    expect(prevSubject.summary.incorrectCount).toBe(1);
    expect(prevSubject.summary.voidCount).toBe(1);
    expect(globalDash.taxonomyRollup.unclassified.questionIds).toHaveLength(1);
    expect(globalDash.unclassifiedByExam[0]?.examId).toBe(exam1.examId);

    // 5. Filtro por banca "Cebraspe" -> escala homogenea -> pontuacao consolidada disponivel!
    const cebraspeDash = await analyticsService.getDashboardAnalytics(userAId, {
      board: 'Cebraspe',
    });
    expect(cebraspeDash.overview.totalExamsCount).toBe(1);
    expect(cebraspeDash.scoreSummary.isComparable).toBe(true);
    // Q1 (+1) + Q2 (-1) + Q4 (+1) = 1.00 pts
    expect(cebraspeDash.scoreSummary.netScore).toBe(1);
    expect(cebraspeDash.scoreSummary.maxPossibleScore).toBe(3);

    // 6. Filtro por statusScope = IN_PROGRESS -> apenas Prova 2 (FCC)
    const inProgressDash = await analyticsService.getDashboardAnalytics(userAId, {
      statusScope: 'IN_PROGRESS',
    });
    expect(inProgressDash.overview.totalExamsCount).toBe(1);
    expect(inProgressDash.examsBreakdown[0]?.examId).toBe(exam2.examId);
    expect(inProgressDash.overview.blankCount).toBe(1);
    expect(inProgressDash.overview.pendingCount).toBe(1);
    expect(inProgressDash.overview.answeredPrecisionPct).toBeNull(); // 0 respondidas -> null!

    // 7. Filtro por materia "Direito Previdenciário" -> apenas 3 questoes (exclui Q4 nao classificada e Prova 2)
    const subjectDash = await analyticsService.getDashboardAnalytics(userAId, {
      subjectId: prevSubject.id,
    });
    expect(subjectDash.overview.totalQuestions).toBe(3);
    expect(subjectDash.taxonomyRollup.subjects).toHaveLength(1);
    expect(subjectDash.taxonomyRollup.unclassified.questionIds).toHaveLength(0);

    // 8. Combinacao vazia (Cebraspe + IN_PROGRESS)
    const emptyFiltered = await analyticsService.getDashboardAnalytics(userAId, {
      board: 'Cebraspe',
      statusScope: 'IN_PROGRESS',
    });
    expect(emptyFiltered.hasAnyExams).toBe(true);
    expect(emptyFiltered.overview.totalQuestions).toBe(0);

    // 9. Isolamento Multi-Tenant: Usuario B nao ve nada de Usuario A mesmo passando examId de A
    const userBDash = await analyticsService.getDashboardAnalytics(userBId, {
      examId: exam1.examId,
    });
    expect(userBDash.hasAnyExams).toBe(false);
    expect(userBDash.overview.totalQuestions).toBe(0);
    expect(userBDash.availableFilters.exams).toHaveLength(0);
  });
});
