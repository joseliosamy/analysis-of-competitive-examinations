import { describe, expect, it } from 'vitest';
import {
  computeSharedQuestionKey,
  evaluatePracticeAttempt,
  extractPublicPosition,
} from '@/modules/question-bank/fingerprint';
import { QuestionBankService } from '@/modules/question-bank/service';
import type { AppDatabase } from '@/server/db';
import {
  examQuestions,
  questionClassifications,
  subjects,
  topicNodes,
  userQuestionResponses,
} from '@/server/db/schema';

describe('Banco de Questões — fingerprint, privacidade e avaliação', () => {
  it('deduplica a mesma questão importada por usuários distintos ignorando variações de espaço/caixa', () => {
    const keyUserA = computeSharedQuestionKey({
      questionType: 'TRUE_FALSE',
      statement: 'A seguridade social compreende saúde, previdência e assistência social.',
      board: 'CESPE / CEBRASPE',
      examYear: 2016,
      officialAnswer: 'TRUE',
      isVoid: false,
    });

    const keyUserB = computeSharedQuestionKey({
      questionType: 'true_false',
      statement: '  A seguridade social   compreende saude, previdencia e assistencia social. ',
      board: 'cespe / cebraspe',
      examYear: 2016,
      officialAnswer: 'true',
      isVoid: false,
    });

    expect(keyUserA).toBe(keyUserB);
    expect(keyUserA).toHaveLength(32);
  });

  it('extrai somente o cargo público no formato "Cargo(s): ..." sem vazar anotações privadas', () => {
    expect(extractPublicPosition('Cargo(s): Técnico do Seguro Social')).toBe(
      'Técnico do Seguro Social',
    );
    expect(extractPublicPosition('Minha prova secreta de revisão pessoal')).toBeNull();
    expect(extractPublicPosition(null)).toBeNull();
  });

  it('avalia corretamente Certo/Errado, Múltipla Escolha, Em branco e Anulada no backend', () => {
    expect(
      evaluatePracticeAttempt({
        questionType: 'TRUE_FALSE',
        officialAnswer: 'TRUE',
        isVoid: false,
        answerState: 'ANSWERED',
        selectedAnswer: 'C',
      }).outcome,
    ).toBe('CORRECT');

    expect(
      evaluatePracticeAttempt({
        questionType: 'TRUE_FALSE',
        officialAnswer: 'TRUE',
        isVoid: false,
        answerState: 'ANSWERED',
        selectedAnswer: 'E',
      }).outcome,
    ).toBe('INCORRECT');

    expect(
      evaluatePracticeAttempt({
        questionType: 'MULTIPLE_CHOICE',
        officialAnswer: 'C',
        isVoid: false,
        answerState: 'ANSWERED',
        selectedAnswer: 'c',
      }).outcome,
    ).toBe('CORRECT');

    expect(
      evaluatePracticeAttempt({
        questionType: 'TRUE_FALSE',
        officialAnswer: 'TRUE',
        isVoid: false,
        answerState: 'BLANK',
        selectedAnswer: null,
      }).outcome,
    ).toBe('BLANK');

    expect(
      evaluatePracticeAttempt({
        questionType: 'TRUE_FALSE',
        officialAnswer: null,
        isVoid: true,
        answerState: 'ANSWERED',
        selectedAnswer: 'TRUE',
      }).outcome,
    ).toBe('VOID');
  });
});

describe('QuestionBankService — listagem compartilhada, filtros, privacidade e isolamento', () => {
  function createMockDb() {
    const rawExamQuestions = [
      // Questao 1 importada pelo Usuario A
      {
        sourceQuestionId: 'q-user-a-1',
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        statement: 'A seguridade social compreende saúde, previdência e assistência social.',
        optionsJson: null,
        officialAnswer: 'TRUE',
        isVoid: false,
        additionalInfo: { complementary_content: 'Texto base constitucional.' },
        board: 'CEBRASPE',
        examYear: 2016,
        contestName: 'INSS 2016',
        institution: 'INSS',
        description: 'Cargo(s): Técnico do Seguro Social',
      },
      // Mesma questao 1 importada pelo Usuario B (deve ser deduplicada!)
      {
        sourceQuestionId: 'q-user-b-dup',
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        statement: 'A seguridade social compreende saúde, previdência e assistência social.',
        optionsJson: null,
        officialAnswer: 'TRUE',
        isVoid: false,
        additionalInfo: null,
        board: 'CEBRASPE',
        examYear: 2016,
        contestName: 'INSS 2016',
        institution: 'INSS',
        description: 'Nota privada do usuario B que nao pode vazar',
      },
      // Questao 2 de Direito Administrativo importada pelo Usuario B
      {
        sourceQuestionId: 'q-user-b-2',
        questionNumber: 2,
        questionType: 'MULTIPLE_CHOICE',
        statement: 'Assinale a alternativa correta sobre os atributos dos atos administrativos.',
        optionsJson: [
          { key: 'A', text: 'Presunção absoluta' },
          { key: 'B', text: 'Imperatividade' },
        ],
        officialAnswer: 'B',
        isVoid: false,
        additionalInfo: null,
        board: 'FCC',
        examYear: 2022,
        contestName: 'TRF 2022',
        institution: 'TRF',
        description: 'Cargo(s): Analista Judiciário',
      },
    ];

    const rawClassifications = [
      { examQuestionId: 'q-user-a-1', subjectId: 'subj-prev', topicNodeId: 'topic-seg' },
      { examQuestionId: 'q-user-b-2', subjectId: 'subj-adm', topicNodeId: 'topic-atos' },
    ];

    const rawSubjects = [
      { id: 'subj-prev', name: 'Direito Previdenciário' },
      { id: 'subj-adm', name: 'Direito Administrativo' },
    ];

    const rawTopics = [
      { id: 'topic-seg', parentId: null, name: 'Seguridade Social' },
      { id: 'topic-atos', parentId: null, name: 'Atos Administrativos' },
    ];

    const storedResponses: Array<{
      id: string;
      userId: string;
      questionKey: string;
      sourceQuestionId: string | null;
      answerState: string;
      selectedAnswer: string | null;
      outcome: string;
      attemptsCount: number;
      correctCount: number;
      incorrectCount: number;
      answeredAt: Date;
      updatedAt: Date;
    }> = [];

    let examQuestionsMutated = false;

    const mockDb = {
      select: () => ({
        from: (table: unknown) => {
          if (table === examQuestions) {
            return {
              innerJoin: () => ({
                where: () => ({
                  orderBy: async () => rawExamQuestions,
                }),
              }),
            };
          }
          if (table === questionClassifications) {
            return { where: async () => rawClassifications };
          }
          if (table === subjects) {
            return Promise.resolve(rawSubjects);
          }
          if (table === topicNodes) {
            return Promise.resolve(rawTopics);
          }
          if (table === userQuestionResponses) {
            return {
              where: () => {
                // Retorna apenas as respostas gravadas para o usuario da consulta
                const result = [...storedResponses];
                return Object.assign(Promise.resolve(result), {
                  limit: async () => result.slice(0, 1),
                });
              },
            };
          }
          return Promise.resolve([]);
        },
      }),
      insert: (table: unknown) => {
        if (table === examQuestions) examQuestionsMutated = true;
        return {
          values: (val: Record<string, unknown>) => ({
            returning: async () => {
              const row = {
                id: `resp-${storedResponses.length + 1}`,
                userId: String(val.userId),
                questionKey: String(val.questionKey),
                sourceQuestionId: (val.sourceQuestionId as string | null) ?? null,
                answerState: String(val.answerState),
                selectedAnswer: (val.selectedAnswer as string | null) ?? null,
                outcome: String(val.outcome),
                attemptsCount: Number(val.attemptsCount ?? 1),
                correctCount: Number(val.correctCount ?? 0),
                incorrectCount: Number(val.incorrectCount ?? 0),
                answeredAt: (val.answeredAt as Date) ?? new Date(),
                updatedAt: (val.updatedAt as Date) ?? new Date(),
              };
              storedResponses.push(row);
              return [row];
            },
          }),
        };
      },
      update: (table: unknown) => {
        if (table === examQuestions) examQuestionsMutated = true;
        return {
          set: (val: Record<string, unknown>) => ({
            where: () => ({
              returning: async () => {
                const target = storedResponses[0];
                if (target) {
                  Object.assign(target, val);
                  return [target];
                }
                return [];
              },
            }),
          }),
        };
      },
    };

    return {
      db: mockDb as unknown as AppDatabase,
      getExamQuestionsMutated: () => examQuestionsMutated,
    };
  }

  it('deduplica questões de múltiplos usuários, oculta dados privados e filtra por matéria/banca/ano/status', async () => {
    const { db, getExamQuestionsMutated } = createMockDb();
    const service = new QuestionBankService(db);

    // 1. Listagem compartilhada: 3 registros brutos -> 2 questões globais únicas
    const all = await service.listQuestions('user-c', {});
    expect(all.totalCount).toBe(2);
    expect(all.items).toHaveLength(2);
    // Garante ausência de campos privados no DTO
    for (const item of all.items) {
      expect('userId' in item).toBe(false);
      expect('examName' in item).toBe(false);
      expect(item.position).not.toContain('Nota privada');
    }

    // 2. Filtro por matéria, banca e ano
    const byBoardAndYear = await service.listQuestions('user-c', {
      subject: 'Direito Administrativo',
      board: 'FCC',
      year: 2022,
    });
    expect(byBoardAndYear.totalCount).toBe(1);
    expect(byBoardAndYear.items[0]?.board).toBe('FCC');

    // 3. Resolver questão no banco NÃO altera exam_questions
    const firstKey = all.items[0]!.questionKey;
    const answerRes = await service.submitAnswer('user-c', {
      questionKey: firstKey,
      answerState: 'ANSWERED',
      selectedAnswer: 'TRUE',
    });
    expect(answerRes.outcome).toBe('CORRECT');
    expect(answerRes.userStats.resolvedCount).toBe(1);
    expect(answerRes.userStats.correctCount).toBe(1);
    expect(getExamQuestionsMutated()).toBe(false);

    // 4. Filtro por status pessoal (CORRECT / UNRESOLVED / INCORRECT)
    const onlyCorrect = await service.listQuestions('user-c', { status: 'CORRECT' });
    expect(onlyCorrect.totalCount).toBe(1);
    expect(onlyCorrect.items[0]?.questionKey).toBe(firstKey);

    const onlyUnresolved = await service.listQuestions('user-c', { status: 'UNRESOLVED' });
    expect(onlyUnresolved.totalCount).toBe(1);
    expect(onlyUnresolved.items[0]?.questionKey).not.toBe(firstKey);

    const onlyIncorrect = await service.listQuestions('user-c', { status: 'INCORRECT' });
    expect(onlyIncorrect.totalCount).toBe(0);
  });
});
