import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssessmentService } from '@/modules/assessment/service';
import { IMPORT_SCHEMA_VERSION } from '@/modules/imports/contract';
import { ImportService } from '@/modules/imports/service';
import { createIsolatedTestDatabase } from '@/server/db';
import { examEvaluations, examQuestions, users } from '@/server/db/schema';

describe('Marco 7 — Integracao Motor de Avaliacao, Persistencia, Snapshots e Seguranca Anti-IDOR', () => {
  let dbHandle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let importService: ImportService;
  let assessmentService: AssessmentService;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    dbHandle = await createIsolatedTestDatabase();
    importService = new ImportService(dbHandle.db);
    assessmentService = new AssessmentService(dbHandle.db);

    const [uA] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Avaliacao A', email: 'assess-a@example.com' })
      .returning({ id: users.id });
    const [uB] = await dbHandle.db
      .insert(users)
      .values({ name: 'Candidato Avaliacao B', email: 'assess-b@example.com' })
      .returning({ id: users.id });

    userAId = uA!.id;
    userBId = uB!.id;
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it('integra prova importada (Marco 6), registra respostas separadas do gabarito, conclui avaliacao sem converter MISSING em BLANK e persiste snapshots reproduziveis', async () => {
    const importPayload = {
      schema_version: IMPORT_SCHEMA_VERSION,
      exam: {
        title: 'Simulado Cebraspe INSS — Avaliação',
        contest: 'INSS',
        board: 'Cebraspe',
        taken_at: '2025-11-20',
        origin_type: 'OWN_SIMULATED',
        evaluation_mode: 'MIXED',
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
          question_type: 'MULTIPLE_CHOICE',
          statement: 'Questão 1 — Múltipla escolha 4 alternativas',
          options: [
            { key: 'A', text: 'A' },
            { key: 'B', text: 'B' },
            { key: 'C', text: 'C' },
            { key: 'D', text: 'D' },
          ],
          official_answer: { status: 'DEFINED', value: 'B' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Benefícios em espécie', 'Salário-família', 'Requisitos'],
          },
        },
        {
          question_number: 2,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 2 — Certo ou Errado',
          official_answer: { status: 'DEFINED', value: 'FALSE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Benefícios', 'Benefícios em espécie'],
          },
        },
        {
          question_number: 3,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 3 — Deixada em branco pelo candidato',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Custeio'],
          },
        },
        {
          question_number: 4,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 4 — Anulada pela banca',
          official_answer: { status: 'VOID', value: null },
          classification: {
            subject: 'Direito Previdenciário',
            topic_path: ['Custeio'],
          },
        },
        {
          question_number: 5,
          question_type: 'TRUE_FALSE',
          statement: 'Questão 5 — Não informada (deve permanecer PENDING, nunca BLANK)',
          official_answer: { status: 'DEFINED', value: 'TRUE' },
          classification: { subject: null, topic_path: [] },
        },
      ],
    };

    const preview = await importService.previewImport(userAId, {
      rawJsonText: JSON.stringify(importPayload),
      inputMethod: 'DIRECT_PASTE',
    });

    const resolutions: Record<string, { action: 'CREATE_CATEGORY' }> = {};
    for (const group of preview.unknownCategories) {
      resolutions[group.pathKey] = { action: 'CREATE_CATEGORY' };
    }

    const committed = await importService.commitImport(userAId, {
      previewBatchId: preview.previewBatchId!,
      categoryResolutions: resolutions,
      allowWarnings: true,
      overrideDuplicateHash: false,
    });

    const initialDetail = await assessmentService.getExamAssessmentDetail(
      userAId,
      committed.examId,
    );
    expect(initialDetail.questions).toHaveLength(5);
    expect(initialDetail.summary.pendingCount).toBe(4); // Q1, Q2, Q3, Q5 MISSING; Q4 VOID
    expect(initialDetail.summary.voidCount).toBe(1);

    const [q1, q2, q3] = initialDetail.questions;

    // Rejeita alternativa inexistente ('E' em questao A..D)
    await expect(
      assessmentService.saveQuestionAnswer(userAId, committed.examId, q1!.id, {
        answerState: 'ANSWERED',
        selectedAnswer: 'E',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ANSWER_OPTION', statusCode: 422 });

    // Rejeita tentativa de manipular pontuacao pelo cliente (.strict() no Zod)
    await expect(
      assessmentService.saveQuestionAnswer(userAId, committed.examId, q1!.id, {
        answerState: 'ANSWERED',
        selectedAnswer: 'B',
        awardedPoints: 999,
      } as unknown as Parameters<typeof assessmentService.saveQuestionAnswer>[3]),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 422 });

    // Registra Q1 = B (correta), Q2 = TRUE (incorreta), Q3 = BLANK (em branco), Q5 permanece MISSING
    const savedQ1 = await assessmentService.saveQuestionAnswer(userAId, committed.examId, q1!.id, {
      answerState: 'ANSWERED',
      selectedAnswer: 'B',
      expectedVersion: q1!.version,
    });
    expect(savedQ1.question.evaluation.outcome).toBe('CORRECT');

    // Concorrencia otimista: enviar versao antiga de Q1 deve falhar com 409 VERSION_CONFLICT
    await expect(
      assessmentService.saveQuestionAnswer(userAId, committed.examId, q1!.id, {
        answerState: 'ANSWERED',
        selectedAnswer: 'A',
        expectedVersion: q1!.version, // stale!
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });

    await assessmentService.saveQuestionAnswer(userAId, committed.examId, q2!.id, {
      answerState: 'ANSWERED',
      selectedAnswer: 'TRUE',
    });
    await assessmentService.saveQuestionAnswer(userAId, committed.examId, q3!.id, {
      answerState: 'BLANK',
      selectedAnswer: null,
    });

    // Verifica que gabarito oficial de Q2 continua intocado ('FALSE') no banco
    const [q2Db] = await dbHandle.db
      .select({
        officialAnswer: examQuestions.officialAnswer,
        selectedAnswer: examQuestions.selectedAnswer,
      })
      .from(examQuestions)
      .where(eq(examQuestions.id, q2!.id));
    expect(q2Db?.officialAnswer).toBe('FALSE');
    expect(q2Db?.selectedAnswer).toBe('TRUE');

    // Conclui avaliacao -> Q5 continua MISSING/PENDING (NAO vira BLANK!)
    const concluded = await assessmentService.concludeExamEvaluation(userAId, committed.examId);
    expect(concluded.exam.status).toBe('ANALYZED');
    expect(concluded.summary).toMatchObject({
      totalQuestions: 5,
      validQuestions: 3, // Q1 (C) + Q2 (W) + Q3 (B)
      answeredQuestions: 2, // Q1 + Q2
      correctCount: 1,
      incorrectCount: 1,
      blankCount: 1,
      voidCount: 1,
      pendingCount: 1, // Q5 permanece pendente!
      grossScore: 1,
      netScore: 0, // +1 - 1 + 0
      maxPossibleScore: 3,
      overallAccuracyPct: 33.33,
      answeredPrecisionPct: 50,
      responseRatePct: 66.67,
    });

    // Verifica roll-up hierarquico de 5 niveis + isolamento de Q5 nao classificada
    expect(concluded.taxonomyRollup.subjects).toHaveLength(1);
    expect(concluded.taxonomyRollup.subjects[0]?.summary.totalQuestions).toBe(4);
    expect(concluded.taxonomyRollup.unclassified.questionNumbers).toEqual([5]);

    // Alterar regra de pontuacao para AWARD_ALL + erro = -0.5 -> recalcula controladamente (CORRECTED) e preserva historico de snapshots!
    const recalculated = await assessmentService.updateExamScoringRules(userAId, committed.examId, {
      pointsPerCorrect: 2,
      pointsPerWrong: -0.5,
      pointsPerBlank: 0,
      voidPolicy: 'AWARD_ALL',
      allowNegativeScore: true,
    });
    expect(recalculated.exam.status).toBe('CORRECTED');
    // Q1 (+2) + Q2 (-0.5) + Q3 (0) + Q4 anulada AWARD_ALL (+2) = 3.50 liquido, 4.00 bruto, 8.00 max
    expect(recalculated.summary.grossScore).toBe(4);
    expect(recalculated.summary.netScore).toBe(3.5);
    expect(recalculated.summary.maxPossibleScore).toBe(8);

    const snapshots = await dbHandle.db
      .select()
      .from(examEvaluations)
      .where(eq(examEvaluations.examId, committed.examId));
    expect(snapshots.length).toBeGreaterThanOrEqual(2);

    // Isolamento Anti-IDOR: Usuario B nao pode ler, responder, avaliar nem alterar regras da prova de Usuario A
    await expect(
      assessmentService.getExamAssessmentDetail(userBId, committed.examId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    await expect(
      assessmentService.saveQuestionAnswer(userBId, committed.examId, q1!.id, {
        answerState: 'ANSWERED',
        selectedAnswer: 'A',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    await expect(
      assessmentService.concludeExamEvaluation(userBId, committed.examId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });

    await expect(
      assessmentService.updateExamScoringRules(userBId, committed.examId, {
        pointsPerCorrect: 1,
        pointsPerWrong: 0,
        pointsPerBlank: 0,
        voidPolicy: 'EXCLUDE_FROM_TOTAL',
        allowNegativeScore: true,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
  });
});
