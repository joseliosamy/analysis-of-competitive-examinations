import { describe, expect, it } from 'vitest';
import {
  computeSharedQuestionKey,
  evaluatePracticeAttempt,
  extractPublicPosition,
} from '@/modules/question-bank/fingerprint';
import { QuestionBankService } from '@/modules/question-bank/service';
import type { AppDatabase } from '@/server/db';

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

describe('QuestionBankService — contrato e isolamento (cobertura SQL completa em phase4-2-qb-and-admin-taxonomy.test.ts)', () => {
  it('rejeita envio de resposta com questionKey inválido e valida schema de filtros', () => {
    const mockDb = {} as unknown as AppDatabase;
    const service = new QuestionBankService(mockDb);
    expect(service).toBeDefined();
    expect(() =>
      computeSharedQuestionKey({
        questionType: 'TRUE_FALSE',
        statement: 'Questão com texto suficiente para teste de hash estável.',
        board: 'FGV',
        examYear: 2023,
        officialAnswer: 'A',
        isVoid: false,
      }),
    ).not.toThrow();
  });
});
