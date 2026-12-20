import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssessmentService } from '@/modules/assessment/service';
import { HistoryError } from '@/modules/history/errors';
import { HistoryService } from '@/modules/history/service';
import { IMPORT_SCHEMA_VERSION } from '@/modules/imports/contract';
import { ImportService } from '@/modules/imports/service';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { subjects, topicNodes, users } from '@/server/db/schema';

describe('Marco 9 — HistoryService, Comparacao Heterogenea, Evolucao, Integridade Historica e Anti-IDOR', () => {
  let dbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let importService: ImportService;
  let assessmentService: AssessmentService;
  let taxonomyService: TaxonomyService;
  let historyService: HistoryService;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    dbHandle = await createIsolatedTestDatabase();
    importService = new ImportService(dbHandle.db);
    assessmentService = new AssessmentService(dbHandle.db);
    taxonomyService = new TaxonomyService(dbHandle.db);
    historyService = new HistoryService(dbHandle.db);

    const [uA] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Historico A', email: 'hist-a@example.com' })
      .returning({ id: users.id });
    const [uB] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Historico B', email: 'hist-b@example.com' })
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

  it('cobre listagem, filtros, ordenacao, paginacao, comparacao heterogenea (BR-009/BR-021), integridade de snapshots, gerenciamento seguro e isolamento Usuario A vs B', async () => {
    // 1. Estado vazio
    const emptyOverview = await historyService.getHistoryOverview(userAId);
    expect(emptyOverview.hasAnyExams).toBe(false);
    expect(emptyOverview.items).toHaveLength(0);
    expect(emptyOverview.evolution.trendCategory).toBe('INSUFFICIENT_DATA');

    // 2. Importa 3 provas para Usuario A (datas, bancas, orgaos, regras e tamanhos distintos)
    // Prova 1 (2026-01-15, Cebraspe +1/-1, 3 questoes, 1 de 4 niveis, 1 homonima em Dir. Adm, 1 sem classificacao)
    const exam1 = await importAndCommit(userAId, {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Simulado 01 — INSS Cebraspe',
        contest: 'INSS 2026',
        institution: 'Instituto Nacional do Seguro Social',
        board: 'Cebraspe',
        year: 2026,
        taken_at: '2026-01-15',
        origin_type: 'OWN_SIMULATED',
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
          statement: 'Salário-família requisito 1',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'FALSE' }, // ERRO
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
          },
          comment: 'Comentário oficial registrado Q1',
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Salário-família requisito 2',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'FALSE' }, // ERRO
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 3,
          question_type: 'TRUE_FALSE',
          statement: 'Concessão em Direito Administrativo (nó homônimo)',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'TRUE' }, // ACERTO
          classification: {
            subject: 'Direito Administrativo',
            topic_path: ['Serviços Públicos', 'Requisitos'],
          },
        },
      ],
    });
    await assessmentService.concludeExamEvaluation(userAId, exam1.examId); // 1/3 = 33.33%, nota -1.00

    // Prova 2 (2026-02-15, FCC +1/0, 4 questoes: melhora parcial mas ainda <60% em Salario-familia; inclui Portugues que nao existia na Prova 1)
    const exam2 = await importAndCommit(userAId, {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Simulado 02 — TRT FCC',
        contest: 'TRT 2026',
        institution: 'Tribunal Regional do Trabalho',
        board: 'FCC',
        year: 2026,
        taken_at: '2026-02-15',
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
          statement: 'Salário-família FCC Q1',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'B' }, // ERRO
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 2,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Salário-família FCC Q2',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'A' }, // ACERTO
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 3,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Sintaxe Q3',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'A' }, // ACERTO
          classification: {
            subject: 'Língua Portuguesa',
            topic_path: ['Sintaxe'],
          },
        },
        {
          question_number: 4,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão sem classificação FCC',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          user_attempt: { answer_state: 'BLANK', selected_answer: null }, // EM BRANCO
          classification: { subject: null, topic_path: [] },
        },
      ],
    });
    await assessmentService.concludeExamEvaluation(userAId, exam2.examId); // 2/4 = 50.00%, nota 2.00

    // Prova 3 (2026-03-15, Rascunho em andamento — nao concluida)
    const exam3 = await importAndCommit(userAId, {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Prova Rascunho 03 — FGV',
        contest: 'Receita Federal',
        board: 'FGV',
        taken_at: '2026-03-15',
        origin_type: 'PAST_EXAM',
        evaluation_mode: 'MULTIPLE_CHOICE',
      },
      questions: [
        {
          question_number: 1,
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão em preenchimento',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
          ],
          official_answer: { status: 'DEFINED', value: 'A' },
          user_attempt: { answer_state: 'ANSWERED', selected_answer: 'A' },
          classification: { subject: 'Língua Portuguesa', topic_path: ['Sintaxe'] },
        },
      ],
    });

    // 3. Listagem, Paginacao, Ordenacao e Estados Visuais
    const page1 = await historyService.getHistoryOverview(userAId, {
      page: 1,
      pageSize: 2,
      sortBy: 'RECENT_FIRST',
    });
    expect(page1.pagination.totalItems).toBe(3);
    expect(page1.pagination.totalPages).toBe(2);
    expect(page1.items).toHaveLength(2);
    expect(page1.items[0]?.examId).toBe(exam3.examId);
    expect(page1.items[0]?.visualState).toBe('IN_PROGRESS'); // Nunca marcada como COMPLETED!
    expect(page1.items[0]?.completedAt).toBeNull();
    expect(page1.items[1]?.examId).toBe(exam2.examId);
    expect(page1.items[1]?.visualState).toBe('COMPLETED');
    expect(page1.items[1]?.institution).toBe('Tribunal Regional do Trabalho');
    expect(page1.items[1]?.examYear).toBe(2026);
    expect(page1.items[1]?.completedAt).not.toBeNull();

    // Ordenacao por HIGHEST_SCORE com escalas incompativeis emite scoreSortNotice (BR-009)
    const byScore = await historyService.getHistoryOverview(userAId, {
      sortBy: 'HIGHEST_SCORE',
    });
    expect(byScore.sorting.isScoreSortComparable).toBe(false);
    expect(byScore.sorting.scoreSortNotice).toContain('regras ou escalas máximas diferentes');

    // Filtro por orgao e periodo
    const byInstitution = await historyService.getHistoryOverview(userAId, {
      institution: 'Instituto Nacional do Seguro Social',
    });
    expect(byInstitution.items).toHaveLength(1);
    expect(byInstitution.items[0]?.examId).toBe(exam1.examId);

    const byPeriod = await historyService.getHistoryOverview(
      userAId,
      { period: 'LAST_30_DAYS' },
      { referenceDate: new Date('2026-03-20T12:00:00Z') },
    );
    expect(byPeriod.items.map((i) => i.examId)).toEqual([exam3.examId]);

    // 4. Dificuldades Recorrentes: "Requisitos" sob Salario-familia apareceu em 2 provas (4q validas, 1 acerto = 25% < 60%) -> RECURRING_DIFFICULTY
    // Ja o homonimo "Requisitos" sob Direito Administrativo apareceu em apenas 1 prova (1q) -> INSUFFICIENT_DATA (sem colisao de homonimo!)
    const fullHistory = await historyService.getHistoryOverview(userAId);
    const prevRequisitos = fullHistory.recurringDifficulties.items.find(
      (i) => i.fullPath === 'Direito Previdenciário > Benefícios > Salário-família > Requisitos',
    );
    const admRequisitos = fullHistory.recurringDifficulties.items.find(
      (i) => i.fullPath === 'Direito Administrativo > Serviços Públicos > Requisitos',
    );
    expect(prevRequisitos?.category).toBe('RECURRING_DIFFICULTY');
    expect(prevRequisitos?.overallAccuracyPct).toBe(25);
    expect(admRequisitos?.category).toBe('INSUFFICIENT_DATA');

    // 5. Comparacao entre Provas Heterogeneas (exam1 Cebraspe 3q +1/-1 vs exam2 FCC 4q +1/0)
    const { comparison } = await historyService.compareExams(userAId, [exam2.examId, exam1.examId]);
    expect(comparison.baselineExamId).toBe(exam1.examId);
    expect(comparison.latestExamId).toBe(exam2.examId);
    expect(comparison.comparability.areRulesIdentical).toBe(false);
    expect(comparison.comparability.areRawScoresDirectlyComparable).toBe(false);
    expect(comparison.comparability.incompatibilityReasons.length).toBeGreaterThanOrEqual(2);

    // Variacao geral de 33.33% para 50.00% = +16.67 p.p. e +50.02% relativo
    expect(comparison.overallInsights.baselineToLatestAccuracyDeltaPp).toBe(16.67);
    expect(comparison.overallInsights.baselineToLatestAccuracyRelativePct).toBe(50.02);

    // Lingua Portuguesa ausente na Prova 1 -> perExam[exam1] === null (renderizado como "—", nunca 0%!)
    const portRow = comparison.subjects.find((s) => s.name === 'Língua Portuguesa');
    expect(portRow).toBeDefined();
    expect(portRow?.perExam[exam1.examId]).toBeNull();
    expect(portRow?.perExam[exam2.examId]?.overallAccuracyPct).toBe(100);
    expect(portRow?.deltaFirstToLastPp).toBeNull();

    // Direito Previdenciario presente em ambas: 0% na Prova 1 -> 50% na Prova 2 = +50.00 p.p.
    const prevRow = comparison.subjects.find((s) => s.name === 'Direito Previdenciário');
    expect(prevRow?.perExam[exam1.examId]?.overallAccuracyPct).toBe(0);
    expect(prevRow?.perExam[exam2.examId]?.overallAccuracyPct).toBe(50);
    expect(prevRow?.deltaFirstToLastPp).toBe(50);

    // Questao nao classificada isolada na comparacao
    expect(comparison.unclassified.perExam[exam1.examId]).toBeNull();
    expect(comparison.unclassified.perExam[exam2.examId]?.totalQuestions).toBe(1);

    // 6. Integridade Historica: retificacao posterior de gabarito/anulacao e renomeacao de assunto NAO apagam nem alteram silenciosamente o Snapshot #1!
    const detailBefore = await historyService.getHistoryExamDetail(userAId, exam1.examId);
    expect(detailBefore.snapshots).toHaveLength(1);
    const snap1 = detailBefore.snapshots[0]!;
    expect(snap1.summary.netScore).toBe(-1);
    expect(snap1.details?.questions[0]?.classification?.fullPathAtEvaluation).toBe(
      'Direito Previdenciário > Benefícios > Salário-família > Requisitos',
    );
    expect(detailBefore.detail.questions[0]?.comment).toBe('Comentário oficial registrado Q1');

    // Anula posteriormente a Questao 1 da Prova 1 e renomeia o topico na taxonomia
    const q1Id = detailBefore.detail.questions[0]!.id;
    const topicIdToRename = detailBefore.detail.questions[0]!.classification!.topicNodeId!;
    await assessmentService.updateQuestionOfficialKey(userAId, exam1.examId, q1Id, {
      isVoid: true,
      reason: 'Questão anulada no gabarito definitivo da banca',
    });
    await taxonomyService.updateTopicNode(userAId, topicIdToRename, {
      name: 'Requisitos Legais de Concessão',
    });

    const detailAfter = await historyService.getHistoryExamDetail(userAId, exam1.examId);
    expect(detailAfter.detail.exam.status).toBe('CORRECTED');
    expect(detailAfter.snapshots).toHaveLength(2);

    // Snapshot mais antigo (#1) permanece 100% imutavel com nota -1, hash original e caminho original!
    const preservedOriginalSnap = detailAfter.snapshots.find((s) => s.id === snap1.id)!;
    expect(preservedOriginalSnap.summary.netScore).toBe(-1);
    expect(preservedOriginalSnap.officialAnswersHash).toBe(snap1.officialAnswersHash);
    expect(preservedOriginalSnap.details?.questions[0]?.classification?.fullPathAtEvaluation).toBe(
      'Direito Previdenciário > Benefícios > Salário-família > Requisitos',
    );

    // Snapshot novo (#2) reflete a anulacao controlada (0,00 pts, 1 acerto e 1 erro = 50%) e o estado atual usa o UUID estavel renomeado!
    const latestSnap = detailAfter.snapshots[0]!;
    expect(latestSnap.triggerReason).toBe('QUESTION_VOID_UPDATED');
    expect(latestSnap.summary.netScore).toBe(0);
    expect(detailAfter.detail.questions[1]?.classification?.fullPath).toBe(
      'Direito Previdenciário > Benefícios > Salário-família > Requisitos Legais de Concessão',
    );
    expect(detailAfter.auditTimeline.some((a) => a.action === 'QUESTION_VOID_UPDATED')).toBe(true);

    // 7. Seguranca Multi-Tenant (Anti-IDOR): Usuario B nao ve, nao compara, nao edita e nao exclui registros do Usuario A
    const userBOverview = await historyService.getHistoryOverview(userBId);
    expect(userBOverview.hasAnyExams).toBe(false);
    expect(userBOverview.items).toHaveLength(0);

    await expect(historyService.getHistoryExamDetail(userBId, exam1.examId)).rejects.toMatchObject({
      statusCode: 404,
    });

    await expect(
      historyService.compareExams(userBId, [exam1.examId, exam2.examId]),
    ).rejects.toBeInstanceOf(HistoryError);

    await expect(
      historyService.updateExamMetadata(userBId, exam1.examId, { name: 'Invasão' }),
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      historyService.deleteExam(userBId, exam1.examId, { confirm: true }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // 8. Gerenciamento Seguro: Arquivar -> Resetar Avaliacao Pessoal (mantem prova!) -> Excluir Prova (preserva taxonomia!)
    await historyService.updateExamMetadata(userAId, exam3.examId, { archived: true });
    const withoutArchived = await historyService.getHistoryOverview(userAId);
    expect(withoutArchived.items.some((i) => i.examId === exam3.examId)).toBe(false);
    const withArchived = await historyService.getHistoryOverview(userAId, {
      includeArchived: true,
    });
    expect(withArchived.items.some((i) => i.examId === exam3.examId)).toBe(true);

    // Resetar avaliacao pessoal da Prova 2 preserva a prova e suas 4 questoes
    const resetRes = await historyService.resetPersonalEvaluation(userAId, exam2.examId);
    expect(resetRes.status).toBe('DRAFT');
    const exam2AfterReset = await historyService.getHistoryExamDetail(userAId, exam2.examId);
    expect(exam2AfterReset.detail.questions).toHaveLength(4);
    expect(exam2AfterReset.detail.questions.every((q) => q.answerState === 'MISSING')).toBe(true);
    expect(exam2AfterReset.snapshots).toHaveLength(0);

    // Exclusao sem confirmacao falha; com confirmacao exclui a prova preservando materias e assuntos
    await expect(
      historyService.deleteExam(userAId, exam3.examId, { confirm: false }),
    ).rejects.toMatchObject({ statusCode: 422 });

    const subjectsBeforeDelete = await dbHandle.db
      .select()
      .from(subjects)
      .where(eq(subjects.userId, userAId));
    const topicsBeforeDelete = await dbHandle.db
      .select()
      .from(topicNodes)
      .where(eq(topicNodes.userId, userAId));

    const delRes = await historyService.deleteExam(userAId, exam3.examId, { confirm: true });
    expect(delRes.deletedExamId).toBe(exam3.examId);

    const subjectsAfterDelete = await dbHandle.db
      .select()
      .from(subjects)
      .where(eq(subjects.userId, userAId));
    const topicsAfterDelete = await dbHandle.db
      .select()
      .from(topicNodes)
      .where(eq(topicNodes.userId, userAId));

    expect(subjectsAfterDelete).toHaveLength(subjectsBeforeDelete.length);
    expect(topicsAfterDelete).toHaveLength(topicsBeforeDelete.length);
  });
});
