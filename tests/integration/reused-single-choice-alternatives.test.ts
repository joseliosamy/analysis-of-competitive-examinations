import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  findReusableExamBySha256,
  normalizeAlternativesJson,
  persistExamSourceToQb,
  sha256Hex,
} from '@/modules/processing/qb-persistence';
import { createIsolatedTestDatabase } from '@/server/db';
import { examQuestions, exams, qbQuestions, users } from '@/server/db/schema';

describe('Reuso de prova SINGLE_CHOICE via SHA-256 (alternativas + fallback exam_questions + metadados)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userId: string;

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    const [u] = await handle.db
      .insert(users)
      .values({ name: 'Reuse Tester', email: 'reuse-mc@example.com', role: 'USER' })
      .returning();
    userId = u!.id;
  });

  afterAll(async () => {
    await handle.close();
  });

  it('normaliza alternativas tanto no formato tupla quanto no formato { key, text }', () => {
    expect(
      normalizeAlternativesJson([
        ['A', 'Texto A'],
        ['B', 'Texto B'],
      ]),
    ).toEqual([
      ['A', 'Texto A'],
      ['B', 'Texto B'],
    ]);
    expect(
      normalizeAlternativesJson([
        { key: 'A', text: 'Texto A' },
        { key: 'B', text: null },
      ]),
    ).toEqual([
      ['A', 'Texto A'],
      ['B', null],
    ]);
    expect(normalizeAlternativesJson([])).toBeNull();
    expect(normalizeAlternativesJson(null)).toBeNull();
  });

  it('preserva alternativas e metadados ao salvar e reutilizar prova SINGLE_CHOICE', async () => {
    const [exam] = await handle.db
      .insert(exams)
      .values({
        userId,
        name: 'IBGE — Recenseador (2010)',
        board: 'Fundação Cesgranrio',
        contestName: 'IBGE 2010',
        takenAt: '2010-05-01',
      })
      .returning();

    const sha = sha256Hex('ibge-2010-prova-branca');
    await persistExamSourceToQb(handle.db, {
      userId,
      examId: exam!.id,
      examTitle: 'IBGE — Recenseador (2010)',
      board: 'Fundação Cesgranrio',
      institution: 'IBGE',
      contestName: 'IBGE 2010',
      positionName: 'Recenseador',
      examYear: 2010,
      bookletCode: 'Prova Branca - Gabarito 1',
      examFileName: 'prova_branca_gabarito1.pdf',
      examFileSha256: sha,
      materials: [],
      questions: [
        {
          n: 1,
          questionType: 'SINGLE_CHOICE',
          statement: 'Enunciado da questão 1',
          alternatives: [
            ['A', 'Alt A'],
            ['B', 'Alt B'],
            ['C', 'Alt C'],
            ['D', 'Alt D'],
          ],
          officialStatus: 'FINAL',
          officialValue: 'B',
        },
      ],
    });

    const reused = await findReusableExamBySha256(handle.db, sha);
    expect(reused).not.toBeNull();
    expect(reused!.metadata).toEqual({
      titulo: 'IBGE — Recenseador (2010)',
      orgao: 'IBGE',
      banca: 'Fundação Cesgranrio',
      ano: 2010,
      cargo: 'Recenseador',
      caderno: 'Prova Branca - Gabarito 1',
    });
    expect(reused!.questions).toHaveLength(1);
    expect(reused!.questions[0]!.alternatives).toEqual([
      ['A', 'Alt A'],
      ['B', 'Alt B'],
      ['C', 'Alt C'],
      ['D', 'Alt D'],
    ]);
  });

  it('recupera alternativas de exam_questions para provas antigas sem options_json em qb_questions e rejeita cache sem alternativas', async () => {
    const [legacyExam] = await handle.db
      .insert(exams)
      .values({
        userId,
        name: 'IBGE Legado (2010)',
        board: 'Fundação Cesgranrio',
        takenAt: '2010-05-01',
      })
      .returning();

    const shaLegacy = sha256Hex('ibge-legacy-no-qb-options');
    await persistExamSourceToQb(handle.db, {
      userId,
      examId: legacyExam!.id,
      examTitle: 'IBGE Legado (2010)',
      board: 'Fundação Cesgranrio',
      examFileSha256: shaLegacy,
      materials: [],
      questions: [
        {
          n: 1,
          questionType: 'SINGLE_CHOICE',
          statement: 'Enunciado legado',
          // Simula registro antigo onde qb_questions.options_json era null
          alternatives: null,
          officialStatus: 'FINAL',
          officialValue: 'B',
        },
      ],
    });

    // Sem exam_questions preenchido ainda -> guarda de integridade deve retornar null (nao usar cache quebrado)
    const blocked = await findReusableExamBySha256(handle.db, shaLegacy);
    expect(blocked).toBeNull();

    // Preenche exam_questions.options_json (como ocorre em provas ja importadas em producao)
    await handle.db.insert(examQuestions).values({
      userId,
      examId: legacyExam!.id,
      questionNumber: 1,
      questionType: 'MULTIPLE_CHOICE',
      statement: 'Enunciado legado',
      optionsJson: [
        { key: 'A', text: 'Op A' },
        { key: 'B', text: 'Op B' },
        { key: 'C', text: 'Op C' },
        { key: 'D', text: 'Op D' },
      ],
      answerState: 'ANSWERED',
      selectedAnswer: 'B',
      officialAnswer: 'B',
    });

    // Agora o fallback de exam_questions recupera todas as alternativas automaticamente
    const recovered = await findReusableExamBySha256(handle.db, shaLegacy);
    expect(recovered).not.toBeNull();
    expect(recovered!.questions[0]!.alternatives).toEqual([
      ['A', 'Op A'],
      ['B', 'Op B'],
      ['C', 'Op C'],
      ['D', 'Op D'],
    ]);

    // Garante que qb_questions realmente estava null (prova de que veio do fallback)
    const qbRow = await handle.db
      .select({ optionsJson: qbQuestions.optionsJson })
      .from(qbQuestions)
      .where(eq(qbQuestions.id, recovered!.questions[0]!.questionId))
      .limit(1);
    expect(qbRow[0]!.optionsJson).toBeNull();
  });
});
