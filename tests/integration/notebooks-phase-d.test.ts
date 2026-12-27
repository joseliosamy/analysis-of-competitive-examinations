import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { NotebookPlayerService } from '@/modules/notebooks/player-service';
import { NotebookDomainError } from '@/modules/notebooks/service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  exams,
  integrationLimitsConfig,
  integrationUsageEvents,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbMaterials,
  qbQuestionMaterials,
  qbQuestionOccurrences,
  qbQuestions,
  studyFolders,
  studyNotebookItems,
  studyNotebooks,
  users,
} from '@/server/db/schema';

describe('Fase D — Ambiente de Resolução de Cadernos (Study Player)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let player: NotebookPlayerService;
  let userAId: string;
  let userBId: string;
  let folderAId: string;
  let notebookAId: string;
  const questionIds: string[] = [];

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    player = new NotebookPlayerService(handle.db);

    const [uA] = await handle.db
      .insert(users)
      .values({ name: 'Tenant A', email: 'phase-d-a@example.com', role: 'USER' })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({ name: 'Tenant B', email: 'phase-d-b@example.com', role: 'USER' })
      .returning();
    userAId = uA!.id;
    userBId = uB!.id;

    const [folder] = await handle.db
      .insert(studyFolders)
      .values({
        tenantId: userAId,
        userId: userAId,
        name: 'Pasta Estudo Fase D',
      })
      .returning();
    folderAId = folder!.id;

    const [exam] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'Simulado Fase D',
        board: 'CEBRASPE',
        examYear: 2025,
        takenAt: '2025-07-01',
      })
      .returning();

    const [ak] = await handle.db
      .insert(qbAnswerKeyVersions)
      .values({
        userId: userAId,
        examId: exam!.id,
        versionType: 'FINAL',
        label: 'Definitivo',
        isCurrent: true,
      })
      .returning();

    const [material] = await handle.db
      .insert(qbMaterials)
      .values({
        userId: userAId,
        examId: exam!.id,
        materialKey: 'mat-phase-d-1',
        materialType: 'TEXT',
        title: 'Texto de Apoio I',
        content: 'Segundo a Constituição Federal de 1988, a República Federativa do Brasil...',
        contentHash: 'mat-hash-phase-d-1',
      })
      .returning();

    const seedDefs = [
      {
        questionType: 'SINGLE_CHOICE',
        statement: 'Questão 1 — Assinale a alternativa correta sobre princípios constitucionais.',
        optionsJson: [
          ['A', 'Alternativa A correta'],
          ['B', 'Alternativa B incorreta'],
          ['C', 'Alternativa C incorreta'],
          ['D', 'Alternativa D incorreta'],
        ],
        complementaryJson: { subjectName: 'Direito Constitucional', topicPath: 'Princípios' },
        official: 'A',
        isVoid: false,
        withMaterial: true,
      },
      {
        questionType: 'SINGLE_CHOICE',
        statement: 'Questão 2 — Assinale a alternativa correta sobre atos administrativos.',
        optionsJson: [
          { key: 'A', text: 'Ato vinculado admite discricionariedade.' },
          { key: 'B', text: 'Presunção de legitimidade é relativa.' },
          { key: 'C', text: 'Autoexecutoriedade existe em todo ato.' },
        ],
        complementaryJson: { subjectName: 'Direito Administrativo', topicPath: 'Atos' },
        official: 'B',
        isVoid: false,
        withMaterial: false,
      },
      {
        questionType: 'TRUE_FALSE',
        statement: 'Questão 3 — Julgue o item: a legalidade exige previsão legal estrita.',
        optionsJson: null,
        complementaryJson: { subjectName: 'Direito Administrativo', topicPath: 'Princípios' },
        official: 'TRUE',
        isVoid: false,
        withMaterial: false,
      },
      {
        questionType: 'SINGLE_CHOICE',
        statement: 'Questão 4 — Questão anulada pela banca examinadora.',
        optionsJson: [
          ['A', 'Opção A'],
          ['B', 'Opção B'],
        ],
        complementaryJson: { subjectName: 'Direito Constitucional', topicPath: 'Direitos' },
        official: null,
        isVoid: true,
        withMaterial: false,
      },
    ];

    for (let i = 0; i < seedDefs.length; i += 1) {
      const def = seedDefs[i]!;
      const [qb] = await handle.db
        .insert(qbQuestions)
        .values({
          userId: userAId,
          questionType: def.questionType,
          statement: def.statement,
          optionsJson: def.optionsJson,
          complementaryJson: def.complementaryJson,
          board: 'CEBRASPE',
          institution: 'PF',
          examYear: 2025,
          contentHash: `phase-d-hash-${i + 1}`,
        })
        .returning({ id: qbQuestions.id });

      await handle.db.insert(qbQuestionOccurrences).values({
        userId: userAId,
        questionId: qb!.id,
        examId: exam!.id,
        questionNumber: i + 1,
      });

      await handle.db.insert(qbAnswerKeyItems).values({
        answerKeyVersionId: ak!.id,
        questionId: qb!.id,
        acceptedAnswerJson: def.official ? { value: def.official } : null,
        isVoid: def.isVoid,
      });

      if (def.withMaterial) {
        await handle.db.insert(qbQuestionMaterials).values({
          questionId: qb!.id,
          materialId: material!.id,
          sortOrder: 0,
        });
      }

      questionIds.push(qb!.id);
    }

    const [nb] = await handle.db
      .insert(studyNotebooks)
      .values({
        tenantId: userAId,
        userId: userAId,
        folderId: folderAId,
        name: 'Caderno Player Fase D',
        totalQuestions: questionIds.length,
        currentIndex: 0,
      })
      .returning();
    notebookAId = nb!.id;

    await handle.db.insert(studyNotebookItems).values(
      questionIds.map((questionId, idx) => ({
        notebookId: notebookAId,
        questionId,
        position: idx,
      })),
    );
  });

  afterAll(async () => {
    await handle.close();
  });

  it('bootstrap retorna índice enxuto das 4 questões e oculta gabarito antes de responder', async () => {
    const boot = await player.getNotebookPlayerBootstrap(
      { tenantId: userAId, userId: userAId },
      notebookAId,
    );

    expect(boot.notebook.id).toBe(notebookAId);
    expect(boot.notebook.folderName).toBe('Pasta Estudo Fase D');
    expect(boot.items).toHaveLength(4);
    expect(boot.items.map((i) => i.status)).toEqual(['UNSOLVED', 'UNSOLVED', 'UNSOLVED', 'VOID']);
    // O indice nao deve carregar statement
    expect('statement' in (boot.items[0] as unknown as Record<string, unknown>)).toBe(false);

    // Questao inicial completa com material associado
    expect(boot.initialQuestion?.position).toBe(0);
    expect(boot.initialQuestion?.materials).toHaveLength(1);
    expect(boot.initialQuestion?.materials[0]?.title).toBe('Texto de Apoio I');
    expect(boot.initialQuestion?.options).toHaveLength(4);
    // Gabarito oculto antes de responder
    expect(boot.initialQuestion?.officialAnswer).toBeNull();
  });

  it('resumo inicial com 0 resolvidas retorna accuracyPct = null (BR-008)', async () => {
    const summary = await player.getNotebookSummary(
      { tenantId: userAId, userId: userAId },
      notebookAId,
    );

    expect(summary.totalQuestions).toBe(4);
    expect(summary.solvedCount).toBe(0);
    expect(summary.voidCount).toBe(1);
    expect(summary.unsolvedCount).toBe(3);
    expect(summary.accuracyPct).toBeNull();
    expect(summary.subjects.length).toBeGreaterThanOrEqual(2);
  });

  it('submitAnswer avalia acerto, erro, TRUE_FALSE normalizado e questão anulada', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    // Q1 (SINGLE_CHOICE): acerto (A == A)
    const r1 = await player.submitAnswer(ctx, notebookAId, {
      questionId: questionIds[0]!,
      position: 0,
      selectedAnswer: 'a',
    });
    expect(r1.status).toBe('CORRECT');
    expect(r1.isCorrect).toBe(true);
    expect(r1.officialAnswer).toBe('A');
    expect(r1.userState.attemptsCount).toBe(1);
    expect(r1.userState.correctCount).toBe(1);

    // Q2 (SINGLE_CHOICE): erro (C != B)
    const r2 = await player.submitAnswer(ctx, notebookAId, {
      questionId: questionIds[1]!,
      position: 1,
      selectedAnswer: 'C',
    });
    expect(r2.status).toBe('INCORRECT');
    expect(r2.isCorrect).toBe(false);
    expect(r2.officialAnswer).toBe('B');
    expect(r2.userState.attemptsCount).toBe(1);
    expect(r2.userState.correctCount).toBe(0);

    // Q3 (TRUE_FALSE): gabarito 'TRUE' normalizado para 'C' == 'Certo'
    const r3 = await player.submitAnswer(ctx, notebookAId, {
      questionId: questionIds[2]!,
      position: 2,
      selectedAnswer: 'Certo',
    });
    expect(r3.status).toBe('CORRECT');
    expect(r3.isCorrect).toBe(true);
    expect(r3.officialAnswer).toBe('C');

    // Q4 (anulada): status VOID sem contar erro
    const r4 = await player.submitAnswer(ctx, notebookAId, {
      questionId: questionIds[3]!,
      position: 3,
      selectedAnswer: 'A',
    });
    expect(r4.status).toBe('VOID');
    expect(r4.isAnnulled).toBe(true);
    expect(r4.officialAnswer).toBeNull();

    // Apos responder Q1, getQuestionAtPosition revela officialAnswer
    const reloadedQ1 = await player.getQuestionAtPosition(ctx, notebookAId, 0);
    expect(reloadedQ1.officialAnswer).toBe('A');
    expect(reloadedQ1.userState.attemptsCount).toBe(1);
  });

  it('updateProgress e updateQuestionState persistem progresso, favorita e anotação', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    const prog = await player.updateProgress(ctx, notebookAId, 99);
    expect(prog.currentIndex).toBe(3); // clamp ao limite

    const state = await player.updateQuestionState(ctx, notebookAId, {
      questionId: questionIds[1]!,
      isFavorite: true,
      personalNote: 'Revisar atributos dos atos administrativos.',
    });
    expect(state.isFavorite).toBe(true);
    expect(state.personalNote).toBe('Revisar atributos dos atos administrativos.');

    const q2 = await player.getQuestionAtPosition(ctx, notebookAId, 1);
    expect(q2.userState.isFavorite).toBe(true);
    expect(q2.userState.personalNote).toBe('Revisar atributos dos atos administrativos.');
  });

  it('getOrGenerateAiCommentary respeita circuit breaker, gera com mock e reutiliza em cache', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    // 1. Bloqueio pelo circuit breaker
    await handle.db.insert(integrationLimitsConfig).values({
      id: 'default',
      geminiDailyRequestLimit: 1,
      geminiDailyTokenLimit: 1000,
      geminiCircuitBreakerPct: 90,
      geminiCircuitBreakerEnabled: true,
    });
    await handle.db.insert(integrationUsageEvents).values({
      provider: 'GEMINI',
      operation: 'CLASSIFY_BATCH',
      status: 'SUCCESS',
      requestsCount: 1,
      inputTokens: 100,
      outputTokens: 50,
    });

    await expect(
      player.getOrGenerateAiCommentary(ctx, notebookAId, questionIds[0]!, {
        apiKey: 'fake-key-for-test',
        model: 'gemini-2.5-flash-lite',
        fetchFn: vi.fn(),
      }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      statusCode: 429,
    });

    // 2. Aumenta limite para permitir geracao com mock
    await handle.db
      .update(integrationLimitsConfig)
      .set({ geminiDailyRequestLimit: 100, geminiDailyTokenLimit: 100_000 })
      .where(eq(integrationLimitsConfig.id, 'default'));

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Explicação didática: o gabarito correto é a alternativa A.' }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 40 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const first = await player.getOrGenerateAiCommentary(ctx, notebookAId, questionIds[0]!, {
      apiKey: 'fake-key-for-test',
      model: 'gemini-2.5-flash-lite',
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    expect(first.cached).toBe(false);
    expect(first.commentary).toContain('gabarito correto é a alternativa A');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // 3. Segunda chamada reutiliza o cache em qb_questions.ai_commentary (0 chamadas Gemini)
    const second = await player.getOrGenerateAiCommentary(ctx, notebookAId, questionIds[0]!, {
      apiKey: 'fake-key-for-test',
      model: 'gemini-2.5-flash-lite',
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    expect(second.cached).toBe(true);
    expect(second.commentary).toBe(first.commentary);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('createWrongQuestionsNotebook cria caderno contendo apenas as erradas', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    const created = await player.createWrongQuestionsNotebook(ctx, notebookAId, {
      name: 'Revisão de Erradas Fase D',
    });
    expect(created.notebook.totalQuestions).toBe(1);
    expect(created.notebook.name).toBe('Revisão de Erradas Fase D');

    const wrongBoot = await player.getNotebookPlayerBootstrap(ctx, created.notebook.id);
    expect(wrongBoot.items).toHaveLength(1);
    expect(wrongBoot.items[0]?.questionId).toBe(questionIds[1]);

    // Resumo atualizado do caderno original
    const summary = await player.getNotebookSummary(ctx, notebookAId);
    expect(summary.solvedCount).toBe(3);
    expect(summary.correctCount).toBe(2);
    expect(summary.incorrectCount).toBe(1);
    expect(summary.favoritesCount).toBe(1);
    expect(summary.accuracyPct).toBeCloseTo(66.7, 1);

    // Caderno com zero erradas retorna 422
    await player.submitAnswer(ctx, created.notebook.id, {
      questionId: questionIds[1]!,
      position: 0,
      selectedAnswer: 'B',
    });
    await expect(
      player.createWrongQuestionsNotebook(ctx, created.notebook.id, {}),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      statusCode: 422,
    });
  });

  it('isola rigorosamente tenant B (anti-IDOR em todos os métodos)', async () => {
    const ctxB = { tenantId: userBId, userId: userBId };

    const expectNotFound = async (fn: () => Promise<unknown>) => {
      await expect(fn()).rejects.toBeInstanceOf(NotebookDomainError);
      await expect(fn()).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
    };

    await expectNotFound(() => player.getNotebookPlayerBootstrap(ctxB, notebookAId));
    await expectNotFound(() => player.getQuestionAtPosition(ctxB, notebookAId, 0));
    await expectNotFound(() =>
      player.submitAnswer(ctxB, notebookAId, {
        questionId: questionIds[0]!,
        position: 0,
        selectedAnswer: 'A',
      }),
    );
    await expectNotFound(() => player.updateProgress(ctxB, notebookAId, 1));
    await expectNotFound(() =>
      player.updateQuestionState(ctxB, notebookAId, {
        questionId: questionIds[0]!,
        isFavorite: true,
      }),
    );
    await expectNotFound(() =>
      player.getOrGenerateAiCommentary(ctxB, notebookAId, questionIds[0]!),
    );
    await expectNotFound(() => player.createWrongQuestionsNotebook(ctxB, notebookAId, {}));
    await expectNotFound(() => player.getNotebookSummary(ctxB, notebookAId));
  });
});
