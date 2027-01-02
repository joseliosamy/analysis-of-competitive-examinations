import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import reference from '../../services/extractor/tests/corpus_keys.json';
import { AssessmentService } from '@/modules/assessment/service';
import {
  ClassifierRateLimitError,
  type BatchClassificationInput,
  type BatchClassificationResult,
  type TaxonomyClassifier,
} from '@/modules/processing/classifier/types';
import { classifyExamQuestionsPersistently } from '@/modules/processing/parallel-classification';
import { commitParallelAttempt } from '@/modules/processing/parallel-commit';
import { localReadingSchema } from '@/modules/processing/parallel-score';
import { createIsolatedTestDatabase } from '@/server/db';
import { examQuestions, users } from '@/server/db/schema';

const USER_ID = randomUUID();
let mockDbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

vi.mock('@/server/db', async () => {
  const actual = await vi.importActual<typeof import('@/server/db')>('@/server/db');
  return {
    ...actual,
    getDb: async () => mockDbHandle.db,
  };
});

/**
 * Monta exatamente o gabarito do candidato do caso de referência IBGE 2010 (Seção 5):
 * - Português (1-10): 7 acertos, 3 erros, 0 anuladas -> 11/15 pts (Q1-5: 3 acertos x1=3; Q6-10: 4 acertos x2=8)
 * - Matemática (11-20): 6 acertos, 4 erros, 0 anuladas -> 12/20 pts (Q11-15: 3 x1.5=4.5; Q16-20: 3 x2.5=7.5)
 * - Conhecimentos Gerais (21-30): 6 acertos, 4 erros, 0 anuladas -> 9/15 pts (Q21-25: 3 x1=3; Q26-30: 3 x2=6)
 * - Conhecimentos Técnicos (31-50): 13 acertos, 6 erros, 1 anulada (Q37 w2) -> 33/50 pts
 *   (Q31-35: 4 x1=4; Q36-40: Q37 void +2 + 3 x2=6; Q41-45: 3 x3=9; Q46-50: 3 x4=12 => 33/50)
 * Total: 32 acertos, 17 erros, 1 anulada, 0 branco, 0 pendentes, 65,31% simples, 65/100 ponderado (63/98 sem anulada).
 */
function buildIbgeReferenceMarks(official: string): string {
  const wrongIndices = new Set([
    // Português: 2 erros em 1-5, 1 erro em 6-10
    4, 5, 10,
    // Matemática: 2 erros em 11-15, 2 erros em 16-20
    14, 15, 19, 20,
    // Conhecimentos Gerais: 2 erros em 21-25, 2 erros em 26-30
    24, 25, 29, 30,
    // Conhecimentos Técnicos: 1 erro em 31-35, 1 erro em 36-40 (Q37 é anulada), 2 erros em 41-45, 2 erros em 46-50
    35,
    40, 44, 45, 49, 50,
  ]);
  const choices = ['A', 'B', 'C', 'D'];
  return [...official]
    .map((ans, idx) => {
      const n = idx + 1;
      if (ans === 'X') return 'A';
      if (wrongIndices.has(n)) {
        return choices.find((c) => c !== ans) ?? 'A';
      }
      return ans;
    })
    .join('');
}

describe('Auditoria do pipeline de provas — Caso de referência IBGE 2010, consistência de regras e classificação persistente', () => {
  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('ALLOW_LOCAL_PGLITE', 'true');
    mockDbHandle = await createIsolatedTestDatabase();
    await mockDbHandle.db.insert(users).values({
      id: USER_ID,
      name: 'Candidato IBGE',
      email: 'ibge-audit@example.com',
      emailVerified: true,
      role: 'USER',
      accountStatus: 'ACTIVE',
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await mockDbHandle.close();
  });

  it('reproduz integralmente IBGE 2010 (título, metadados, 65/100, 65,31%, 63/98 sem anulada e disciplinas 11/15, 12/20, 9/15, 33/50)', async () => {
    const ibgeOfficial = reference['2010-ibge-recenseador-prova-branca-gab1'];
    const ibgeWeights = [
      ...Array<number>(5).fill(1),
      ...Array<number>(5).fill(2),
      ...Array<number>(5).fill(1.5),
      ...Array<number>(5).fill(2.5),
      ...Array<number>(5).fill(1),
      ...Array<number>(5).fill(2),
      ...Array<number>(5).fill(1),
      ...Array<number>(5).fill(2),
      ...Array<number>(5).fill(3),
      ...Array<number>(5).fill(4),
    ];

    // Mesmo simulando um par regravado (id generic:...), os metadados da capa resolvem título, regra e disciplinas!
    const reading = localReadingSchema.parse({
      id: 'generic:ibge-resaved-exam:ibge-resaved-key',
      answers: ibgeOfficial,
      choices: 'ABCD',
      mode: 'MULTIPLE_CHOICE',
      provisional: false,
      weights: ibgeWeights,
      page: 1,
      version: '1',
      catalogVerified: false,
      cached: false,
      readMs: 4900,
      metadata: {
        institution: 'IBGE',
        role: 'Recenseador',
        board: 'Cesgranrio',
        examYear: 2010,
        originalExamDate: 'Maio/2010',
        bookletVersion: 'Prova Branca · Gabarito 1',
        disciplines: [
          { name: 'Língua Portuguesa', from: 1, to: 10 },
          { name: 'Matemática', from: 11, to: 20 },
          { name: 'Conhecimentos Gerais', from: 21, to: 30 },
          { name: 'Conhecimentos Técnicos', from: 31, to: 50 },
        ],
        weightsFromCover: true,
      },
    });

    const marks = buildIbgeReferenceMarks(ibgeOfficial);
    const commitRes = await commitParallelAttempt(mockDbHandle.db, USER_ID, {
      reading,
      marks,
      takenAt: '2027-01-01',
      scheduleBackgroundEnrichment: false,
    });

    expect(commitRes.summary).toMatchObject({
      correct: 32,
      wrong: 17,
      blank: 0,
      void: 1,
      pending: 0,
      accuracy: 65.31,
      score: 65,
      possible: 100,
    });

    const assessment = new AssessmentService(mockDbHandle.db);
    const detail = await assessment.getExamAssessmentDetail(USER_ID, commitRes.examId);

    // 4.1 Metadados e título sem inventar informações; data original separada de takenAt
    expect(detail.exam.name).toBe('IBGE — Recenseador — 2010 (Cesgranrio)');
    expect(detail.exam.institution).toBe('IBGE');
    expect(detail.exam.contestName).toBe('Recenseador');
    expect(detail.exam.board).toBe('Cesgranrio');
    expect(detail.exam.examYear).toBe(2010);
    expect(detail.exam.originalExamDate).toBe('Maio/2010');
    expect(detail.exam.bookletVersion).toBe('Prova Branca · Gabarito 1');
    expect(detail.exam.takenAt).toBe('2027-01-01');
    expect(detail.exam.choicesCount).toBe(4);
    expect(detail.scoringValidation?.confirmed).toBe(true);

    // 5. Resultado geral (atribuindo anulada)
    expect(detail.summary.correctCount).toBe(32);
    expect(detail.summary.incorrectCount).toBe(17);
    expect(detail.summary.voidCount).toBe(1);
    expect(detail.summary.blankCount).toBe(0);
    expect(detail.summary.pendingCount).toBe(0);
    expect(detail.summary.overallAccuracyPct).toBe(65.31);
    expect(detail.summary.netScore).toBe(65);
    expect(detail.summary.maxPossibleScore).toBe(100);

    // 5. Resultado por disciplina com pesos exatos
    const bySubj = new Map(detail.taxonomyRollup.subjects.map((s) => [s.name, s.summary]));
    expect(bySubj.get('Língua Portuguesa')).toMatchObject({
      correctCount: 7,
      incorrectCount: 3,
      voidCount: 0,
      netScore: 11,
      maxPossibleScore: 15,
    });
    expect(bySubj.get('Matemática')).toMatchObject({
      correctCount: 6,
      incorrectCount: 4,
      voidCount: 0,
      netScore: 12,
      maxPossibleScore: 20,
    });
    expect(bySubj.get('Conhecimentos Gerais')).toMatchObject({
      correctCount: 6,
      incorrectCount: 4,
      voidCount: 0,
      netScore: 9,
      maxPossibleScore: 15,
    });
    expect(bySubj.get('Conhecimentos Técnicos')).toMatchObject({
      correctCount: 13,
      incorrectCount: 6,
      voidCount: 1,
      netScore: 33,
      maxPossibleScore: 50,
    });

    // 5. Critério alternativo (excluindo anulada): 63/98 (64,29% dos pontos)
    const excludedDetail = await assessment.updateExamScoringRules(USER_ID, commitRes.examId, {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'EXCLUDE_FROM_TOTAL',
      allowNegativeScore: false,
    });
    expect(excludedDetail.summary.netScore).toBe(63);
    expect(excludedDetail.summary.maxPossibleScore).toBe(98);
    expect(
      Math.round(
        (excludedDetail.summary.netScore / excludedDetail.summary.maxPossibleScore) * 10000,
      ) / 100,
    ).toBe(64.29);
    // Metadados preservados após atualização da regra
    expect(excludedDetail.exam.originalExamDate).toBe('Maio/2010');
    expect(excludedDetail.exam.bookletVersion).toBe('Prova Branca · Gabarito 1');
  });

  it('mantém pontuação oficial pendente (sem chutar 32/49) quando regra do edital não foi confirmada e preserva pesos da capa', async () => {
    const reading = localReadingSchema.parse({
      id: 'generic:unknown-exam-001:unknown-key-001',
      answers: 'ABCDXABCDA',
      choices: 'ABCD',
      mode: 'MULTIPLE_CHOICE',
      provisional: false,
      weights: [1, 1, 2, 2, 2, 1.5, 1.5, 3, 3, 3],
      page: 1,
      version: 'A',
      catalogVerified: false,
      cached: false,
      readMs: 120,
      metadata: {
        institution: 'Prefeitura Exemplo',
        role: 'Analista',
        board: 'FGV',
        examYear: 2026,
        originalExamDate: '12/04/2026',
        bookletVersion: 'Tipo A',
        weightsFromCover: true,
      },
    });

    const commitRes = await commitParallelAttempt(mockDbHandle.db, USER_ID, {
      reading,
      marks: 'ABCDAABCDB',
      takenAt: '2027-01-01',
      scheduleBackgroundEnrichment: false,
    });

    // Prévia/commit NÃO devolve nota oficial presumida
    expect(commitRes.summary.score).toBeNull();
    expect(commitRes.summary.possible).toBeNull();
    expect(commitRes.summary.correct).toBe(8);
    expect(commitRes.summary.wrong).toBe(1);
    expect(commitRes.summary.void).toBe(1);

    const assessment = new AssessmentService(mockDbHandle.db);
    const detail = await assessment.getExamAssessmentDetail(USER_ID, commitRes.examId);
    expect(detail.exam.name).toBe('Prefeitura Exemplo — Analista — 2026 (FGV)');
    expect(detail.scoringValidation?.confirmed).toBe(false);
    expect(detail.scoringValidation?.status).toBe('PENDING_DISCOVERY');
    // Pesos individuais da capa permanecem salvos nas questões!
    expect(detail.questions.map((q) => q.weight)).toEqual([1, 1, 2, 2, 2, 1.5, 1.5, 3, 3, 3]);

    // Quando o usuário confirma a regra manualmente, scoringValidation.confirmed vira true
    const confirmedDetail = await assessment.updateExamScoringRules(USER_ID, commitRes.examId, {
      pointsPerCorrect: 1,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: false,
    });
    expect(confirmedDetail.scoringValidation?.confirmed).toBe(true);
    expect(confirmedDetail.summary.netScore).toBe(17);
    expect(confirmedDetail.summary.maxPossibleScore).toBe(20);
  });

  it('executa classificação persistente em lotes (Matéria oficial + Assunto -> Subassunto) com retomada após 429 sem deixar questões sem tópico', async () => {
    const reading = localReadingSchema.parse({
      id: 'generic:classif-exam-001:classif-key-001',
      answers: 'ABCDABCD',
      choices: 'ABCD',
      mode: 'MULTIPLE_CHOICE',
      provisional: false,
      weights: [],
      page: 1,
      version: '1',
      catalogVerified: false,
      cached: false,
      readMs: 50,
      metadata: {
        institution: 'IBGE',
        role: 'Recenseador',
        board: 'Cesgranrio',
        examYear: 2010,
        disciplines: [
          { name: 'Língua Portuguesa', from: 1, to: 4 },
          { name: 'Conhecimentos Técnicos', from: 5, to: 8 },
        ],
      },
    });

    const commitRes = await commitParallelAttempt(mockDbHandle.db, USER_ID, {
      reading,
      marks: 'ABCDABCD',
      takenAt: '2027-01-01',
      scheduleBackgroundEnrichment: false,
    });

    // Simula os enunciados reais extraídos em segundo plano
    const qs = await mockDbHandle.db
      .select({ id: examQuestions.id, questionNumber: examQuestions.questionNumber })
      .from(examQuestions)
      .where(eq(examQuestions.examId, commitRes.examId));
    for (const q of qs) {
      await mockDbHandle.db
        .update(examQuestions)
        .set({
          statement: `Enunciado completo da questão ${q.questionNumber} sobre Censo e Língua Portuguesa.`,
        })
        .where(eq(examQuestions.id, q.id));
    }

    // Classificador fake que falha com 429 persistente no 2º lote na primeira execução e conclui na retomada
    let calls = 0;
    const flakyClassifier: TaxonomyClassifier = {
      providerName: 'mock-persistent',
      modelName: 'test-model',
      async classifyBatch(input: BatchClassificationInput): Promise<BatchClassificationResult> {
        calls++;
        if (calls >= 2 && calls <= 4) {
          throw new ClassifierRateLimitError('Rate limit simulado no lote 2', 429, 1);
        }
        return {
          provider: 'mock-persistent',
          model: 'test-model',
          items: input.questions.map((q) => ({
            n: q.n,
            matched_node_id: null,
            suggested_subject: q.n <= 4 ? 'Língua Portuguesa' : 'Conhecimentos Técnicos',
            suggested_path:
              q.n <= 4
                ? ['Interpretação de Texto', 'Coesão e Coerência']
                : ['Coleta Censitária', 'Setor Censitário'],
            confidence: 'HIGH',
          })),
        };
      },
    };

    // 1ª execução: lote 1 (Q1-4) conclui, lote 2 pausa por 429 -> checkpoint salvo
    const firstPass = await classifyExamQuestionsPersistently(
      mockDbHandle.db,
      USER_ID,
      commitRes.examId,
      {
        classifier: flakyClassifier,
        batchSize: 4,
        sleepFn: async () => {},
      },
    );
    expect(firstPass.newlyClassified).toBe(4);
    expect(firstPass.progress.withTopic).toBe(4);
    expect(firstPass.progress.pending).toBe(4);
    expect(firstPass.progress.status).toBe('RETRY_NEEDED');

    // 2ª execução (retomada persistente): classifica exatamente as 4 restantes (Q5-8)
    const secondPass = await classifyExamQuestionsPersistently(
      mockDbHandle.db,
      USER_ID,
      commitRes.examId,
      {
        classifier: flakyClassifier,
        batchSize: 4,
        sleepFn: async () => {},
      },
    );
    expect(secondPass.newlyClassified).toBe(4);
    expect(secondPass.progress.withTopic).toBe(8);
    expect(secondPass.progress.pending).toBe(0);
    expect(secondPass.progress.status).toBe('COMPLETE');

    const detail = await new AssessmentService(mockDbHandle.db).getExamAssessmentDetail(
      USER_ID,
      commitRes.examId,
    );
    expect(detail.classificationProgress?.status).toBe('COMPLETE');
    expect(detail.classificationProgress?.pending).toBe(0);
    // Verifica preservação da Matéria oficial + Assunto -> Subassunto em todas as 8 questões
    expect(detail.questions.find((q) => q.questionNumber === 1)?.classification?.fullPath).toBe(
      'Língua Portuguesa > Interpretação de Texto > Coesão e Coerência',
    );
    expect(detail.questions.find((q) => q.questionNumber === 6)?.classification?.fullPath).toBe(
      'Conhecimentos Técnicos > Coleta Censitária > Setor Censitário',
    );
  });

  it('auto-repara tentativa antiga salva com título genérico e 32/49 ao reenviar a mesma prova', async () => {
    const ibgeOfficial = reference['2010-ibge-recenseador-prova-branca-gab1'];
    const marks = buildIbgeReferenceMarks(ibgeOfficial);
    const pairId = 'generic:ibge-legacy-broken:ibge-legacy-key';

    // 1. Simula a gravação antiga quebrada (sem metadados, sem pesos, regra presumida 32/49, 0 disciplinas)
    const oldBrokenReading = localReadingSchema.parse({
      id: pairId,
      answers: ibgeOfficial,
      choices: 'ABCD',
      mode: 'MULTIPLE_CHOICE',
      provisional: false,
      weights: [],
      page: 1,
      version: '1',
      catalogVerified: false,
      cached: false,
      readMs: 100,
    });
    const oldCommit = await commitParallelAttempt(mockDbHandle.db, USER_ID, {
      reading: oldBrokenReading,
      marks,
      takenAt: '2027-01-02',
      scheduleBackgroundEnrichment: false,
    });
    const oldDetail = await new AssessmentService(mockDbHandle.db).getExamAssessmentDetail(
      USER_ID,
      oldCommit.examId,
    );
    expect(oldDetail.exam.name).toBe('Prova objetiva (50 questões)');
    expect(oldDetail.taxonomyRollup.subjects).toHaveLength(0);

    // 2. Reenvia a mesma prova agora com o motor corrigido (metadados + tabela de pesos + disciplinas da capa)
    const healedReading = localReadingSchema.parse({
      id: pairId,
      answers: ibgeOfficial,
      choices: 'ABCD',
      mode: 'MULTIPLE_CHOICE',
      provisional: false,
      weights: [
        ...Array<number>(5).fill(1),
        ...Array<number>(5).fill(2),
        ...Array<number>(5).fill(1.5),
        ...Array<number>(5).fill(2.5),
        ...Array<number>(5).fill(1),
        ...Array<number>(5).fill(2),
        ...Array<number>(5).fill(1),
        ...Array<number>(5).fill(2),
        ...Array<number>(5).fill(3),
        ...Array<number>(5).fill(4),
      ],
      page: 1,
      version: '1',
      catalogVerified: false,
      cached: false,
      readMs: 100,
      metadata: {
        institution: 'IBGE',
        role: 'Recenseador',
        board: 'Cesgranrio',
        examYear: 2010,
        originalExamDate: 'Maio/2010',
        bookletVersion: 'Prova Branca · Gabarito 1',
        disciplines: [
          { name: 'Língua Portuguesa', from: 1, to: 10 },
          { name: 'Matemática', from: 11, to: 20 },
          { name: 'Conhecimentos Gerais', from: 21, to: 30 },
          { name: 'Conhecimentos Técnicos', from: 31, to: 50 },
        ],
        weightsFromCover: true,
      },
    });
    const healedCommit = await commitParallelAttempt(mockDbHandle.db, USER_ID, {
      reading: healedReading,
      marks,
      takenAt: '2027-01-02',
      scheduleBackgroundEnrichment: false,
    });

    // Mesmo ID (sem duplicar tentativa!), agora 100% reparado
    expect(healedCommit.examId).toBe(oldCommit.examId);
    expect(healedCommit.alreadyCommitted).toBe(true);
    expect(healedCommit.summary.score).toBe(65);
    expect(healedCommit.summary.possible).toBe(100);

    const healedDetail = await new AssessmentService(mockDbHandle.db).getExamAssessmentDetail(
      USER_ID,
      healedCommit.examId,
    );
    expect(healedDetail.exam.name).toBe('IBGE — Recenseador — 2010 (Cesgranrio)');
    expect(healedDetail.summary.netScore).toBe(65);
    expect(healedDetail.summary.maxPossibleScore).toBe(100);
    expect(healedDetail.taxonomyRollup.subjects).toHaveLength(4);
  });
});
